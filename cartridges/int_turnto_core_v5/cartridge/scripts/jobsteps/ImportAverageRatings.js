'use strict';

/**
 * importAverageRatings.js
 *
 * The script imports product average star ratings from a TurnTo feed
 *
 * Job Parameters:
 *   ImportFileName : String File name of the file to be imported from TurnTo
 *   IsDisabled : Boolean Mark the step as disabled. This will skip the step and returns a OK status
 */

/* API Includes */
var File = require('dw/io/File');
var FileReader = require('dw/io/FileReader');
var XMLStreamReader = require('dw/io/XMLStreamReader');
var XMLStreamConstants = require('dw/io/XMLStreamConstants');
var ProductMgr = require('dw/catalog/ProductMgr');
var Logger = require('dw/system/Logger');
var Transaction = require('dw/system/Transaction');
var Status = require('dw/system/Status');

/* Script Modules */
var TurnToHelper = require('*/cartridge/scripts/util/TurnToHelperUtil');

/**
 * Parses an optional non-negative integer count attribute from a TurnTo feed node.
 * Absent or empty attributes are treated as omitted (not an error) since feed formats vary.
 * @param {*} rawValue - Raw XML attribute value
 * @returns {Object} Parsed count result with present, valid, and value properties
 */
function parseOptionalCount(rawValue) {
    var str = rawValue != null ? String(rawValue).trim() : '';
    if (str === '') {
        return { present: false, valid: true, value: null };
    }
    if (/^\d+$/.test(str)) {
        return { present: true, valid: true, value: parseInt(str, 10) };
    }
    return { present: true, valid: false, value: null };
}

/**
 * Parses and validates an average star rating preserving feed precision.
 * @param {*} rawText - Raw XML element text
 * @returns {number|null} Validated rating between 0 and 5, or null if invalid
 */
function parseRating(rawText) {
    var str = rawText != null ? String(rawText).trim() : '';
    if (str === '') {
        return null;
    }
    var num = Number(str);
    if (!(num >= 0 && num <= 5)) {
        return null;
    }
    return num;
}

/**
 * @function
 * @name run
 * @description The main function.
 * @returns {dw.system.Status} The exit status for the job step
 */
var run = function run() {
    var xmlStreamReader = null;
    var fileReader = null;
    var error = false;
    var missingFileLocales = [];

    try {
        var args = arguments[0];

        if (args.IsDisabled) {
            return new Status(Status.OK, 'OK', 'Step disabled, skip it...');
        }

        // Load input Parameters
        var importFileName = args.ImportFileName;
        var productNotFoundStatus = args.ProductNotFoundStatus;
        var logging = args.isLoggingEnable;

        // Test mandatory parameters
        if (empty(importFileName)) {
            return new Status(Status.ERROR, 'ERROR', 'One or more mandatory parameters are missing. Import File Name = (' + importFileName + ')');
        }

        // Create archive directory if it does not exist
        var turntoDir = new File(File.IMPEX + File.SEPARATOR + 'TurnTo');
        var archiveFile = new File(turntoDir.fullPath + File.SEPARATOR + 'Archive');

        if (!archiveFile.exists()) {
            archiveFile.mkdirs();
        }

        // loop through all allowed locales per site
        TurnToHelper.getAllowedLocales().forEach(function (currentLocale) {
            var importfile = null;
            try {
                importfile = new File(File.IMPEX + File.SEPARATOR + 'TurnTo' + File.SEPARATOR + currentLocale + File.SEPARATOR + importFileName); // "turnto-skuaveragerating.xml");

                if (importfile.exists()) {
                    // set the request to the current locale so localized attributes will be used
                    request.setLocale(currentLocale);

                    fileReader = new FileReader(importfile, 'UTF-8');
                    xmlStreamReader = new XMLStreamReader(fileReader);

                    while (xmlStreamReader.hasNext()) {
                        var element = xmlStreamReader.next();
                        if (element === XMLStreamConstants.START_ELEMENT) {
                            var localElementName = xmlStreamReader.getLocalName();
                            if (localElementName === 'product') {
                                var product = null;
                                var sku;
                                try {
                                    var productNode = xmlStreamReader.readXMLObject();
                                    sku = String(productNode.attribute('sku')).trim();
                                    if (!sku) {
                                        error = true;
                                        if (logging) {
                                            Logger.error('ERROR missing sku attribute on <product> element');
                                        }
                                    } else {
                                        product = ProductMgr.getProduct(sku);
                                        if (product != null) {
                                            if (logging) {
                                                Logger.info('INFO product is found, product id = {0}', product.ID);
                                            }
                                            var rawReviewCount = productNode.attribute('review_count');
                                            var rawRelatedReviewCount = productNode.attribute('related_review_count');
                                            var rawCommentCount = productNode.attribute('comment_count');
                                            var reviewCount = parseOptionalCount(rawReviewCount);
                                            var relatedReviewCount = parseOptionalCount(rawRelatedReviewCount);
                                            var commentCount = parseOptionalCount(rawCommentCount);
                                            // Rating is the text content of the <product> element, e.g. <product ...>4.6</product>
                                            var ratingText = productNode.text().toString();
                                            var rating = parseRating(ratingText);

                                            if (rating === null) {
                                                error = true;
                                                if (logging) {
                                                    Logger.error('ERROR invalid rating for product sku={0}. Raw text: {1}', sku, ratingText);
                                                }
                                            } else if (!reviewCount.valid || !relatedReviewCount.valid || !commentCount.valid) {
                                                error = true;
                                                if (logging) {
                                                    Logger.error('ERROR invalid review counts for product sku={0}. review_count={1}, related_review_count={2}, comment_count={3}', sku, rawReviewCount, rawRelatedReviewCount, rawCommentCount);
                                                }
                                            } else {
                                                if (logging) {
                                                    Logger.info('INFO setting rating {0} for sku {1}', rating, sku);
                                                }

                                                // Use explicit begin/commit to avoid function-in-loop closure
                                                Transaction.begin();
                                                try {
                                                    product.custom.turntoAverageRating = rating;
                                                    if (reviewCount.present) {
                                                        product.custom.turntoReviewCount = reviewCount.value;
                                                    }
                                                    if (relatedReviewCount.present) {
                                                        product.custom.turntoRelatedReviewCount = relatedReviewCount.value;
                                                    }
                                                    if (commentCount.present) {
                                                        product.custom.turntoCommentCount = commentCount.value;
                                                    }
                                                    Transaction.commit();
                                                } catch (t) {
                                                    Transaction.rollback();
                                                    error = true;
                                                    if (logging) {
                                                        Logger.error('ERROR updating product sku={0} failed due to {1}', sku, t.message);
                                                    }
                                                }
                                            }
                                        } else if (productNotFoundStatus === 'ERROR') {
                                            error = true;
                                            if (logging) {
                                                Logger.error('ERROR product is NULL, product id = {0}', sku);
                                            }
                                        } else if (logging) {
                                            Logger.info('INFO product is NULL, product id = {0}', sku);
                                        }
                                    }
                                } catch (e) {
                                    error = true;
                                    if (logging) {
                                        Logger.error('Product SKU {0} failed to update due to {1}', (product && product.ID) ? product.ID : (sku || 'UNKNOWN'), e.message);
                                    }
                                }
                            }
                        }
                    }
                } else {
                    Logger.error('FAILED: File not found. File Name: {0} for Locale: {1}', importfile.fullPath, currentLocale);
                    missingFileLocales.push(currentLocale);
                }
            } finally {
                if (xmlStreamReader != null) {
                    xmlStreamReader.close();
                    xmlStreamReader = null;
                }
                if (fileReader != null) {
                    fileReader.close();
                    fileReader = null;
                }
                // Archive file per locale to avoid collisions across locales
                if (importfile && importfile.exists()) {
                    var localeArchiveDir = new File(archiveFile.fullPath + File.SEPARATOR + currentLocale);
                    if (!localeArchiveDir.exists()) {
                        localeArchiveDir.mkdirs();
                    }
                    var theArchiveFile = new File(localeArchiveDir.fullPath + File.SEPARATOR + importfile.getName());
                    importfile.renameTo(theArchiveFile);
                }
            }
        });
    } catch (exception) {
        return new Status(Status.ERROR, 'ERROR', 'FAILED An exception occurred while attempting to import average ratings. Error message: ' + exception.message);
    } finally {
        // check all readers are closed in case catch block is hit
        if (xmlStreamReader != null) {
            xmlStreamReader.close();
        }
        if (fileReader != null) {
            fileReader.close();
        }
    }

    // A missing locale file is reported but does not fail the step, since not every locale is guaranteed to receive a feed
    var missingFileNote = missingFileLocales.length
        ? ' No import file found for locale(s): ' + missingFileLocales.join(', ') + '.'
        : '';

    return (error)
        ? new Status(Status.ERROR, 'ERROR', 'FAILED An exception occurred while attempting to import ONE or MORE average ratings, please see prior error messages for details of individual product update errors.' + missingFileNote)
        : new Status(Status.OK, 'OK', 'Import Average Ratings was successful.' + missingFileNote);
};

exports.Run = run;
