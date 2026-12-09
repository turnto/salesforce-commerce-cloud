'use strict';

/**
 * exportCancelledOrders.js
 *
 * The script exports cancelled order data to the Import/Export folder (impex)
 *
 * Job Parameters:
 *   ExportFileName : String File name of the file to be exported to TurnTo
 *   IsDisabled : Boolean Mark the step as disabled. This will skip the step and returns an OK status
 */

var Site = require('dw/system/Site');
var File = require('dw/io/File');
var FileWriter = require('dw/io/FileWriter');
var Order = require('dw/order/Order');
var OrderMgr = require('dw/order/OrderMgr');
var Calendar = require('dw/util/Calendar');
var Status = require('dw/system/Status');

/* Script Modules */
var TurnToHelper = require('*/cartridge/scripts/util/TurnToHelperUtil');
var OrderWriterHelper = require('*/cartridge/scripts/util/OrderWriterHelper');

/**
 * @function
 * @name run
 * @description The main function.
 * @returns {dw.system.Status} The exit status for the job step
 */
exports.Run = function () {
    var errors = [];
    var exportedRowCount = 0;
    var stepFailed = false;
    try {
        var args = arguments[0];

        if (args.IsDisabled) {
            return new Status(Status.OK, 'OK', 'Step disabled, skip it...');
        }

        // Load input Parameters
        var exportFileName = args.ExportFileName;

        // Test mandatory parameters
        if (empty(exportFileName)) {
            return new Status(Status.ERROR, 'ERROR', 'One or more mandatory parameters are missing. Export File Name = (' + exportFileName + ')');
        }

        var cancelledOrderDays = Site.getCurrent().getCustomPreferenceValue('turntoCancelledOrderDays');

        if (empty(cancelledOrderDays)) {
            return new Status(Status.ERROR, 'ERROR', 'Mandatory site preference "turntoCancelledOrderDays" is missing. Export File Name = (' + exportFileName + ')');
        }

        // Get the file path where the output will be stored
        var impexPath = File.getRootDirectory(File.IMPEX).getFullPath();

        var dateLimit = new Calendar();
        dateLimit.add(Calendar.DAY_OF_YEAR, cancelledOrderDays * -1);

        // loop through all allowed locales per site
        var allLocales = TurnToHelper.getAllowedLocales();
        allLocales.forEach(function (currentLocale) {
            var fileWriter = null;
            var orders = null;
            var orderExportFile = null;
            var localeRowCount = 0;
            try {
                var query = 'lastModified >= {0} AND customerLocaleID = {1} AND (status = {2} OR status = {3})';
                orders = OrderMgr.searchOrders(query, 'creationDate asc', dateLimit.getTime(), currentLocale, Order.ORDER_STATUS_CANCELLED, Order.ORDER_STATUS_FAILED);

                if (orders.count) {
                    // Create a TurnTo directory if one doesn't already exist
                    var turntoDir = new File(impexPath + File.SEPARATOR + 'TurnTo' + File.SEPARATOR + currentLocale);
                    if (!turntoDir.exists()) {
                        turntoDir.mkdirs();
                    }

                    // Initialize a file writer for output
                    orderExportFile = new File(turntoDir.getFullPath() + File.SEPARATOR + exportFileName + '_' + currentLocale + '_' + Site.getCurrent().ID + '.txt');

                    fileWriter = new FileWriter(orderExportFile);

                    fileWriter.writeLine('ORDERID\tSKU');

                    // set the request to the current locale so localized attributes will be used
                    request.setLocale(currentLocale);

                    while (orders.hasNext()) {
                        var order = orders.next();
                        try {
                            // using the order writer helper, write the product data
                            var rowsWritten = OrderWriterHelper.writeCancelledOrderData(order, fileWriter);
                            exportedRowCount += rowsWritten;
                            localeRowCount += rowsWritten;
                        } catch (e) {
                            errors.push(TurnToHelper.logJobError('Failed to write cancelled order ' + order.getOrderNo() + ' for locale "' + currentLocale + '"', e));
                        }
                    }
                }
            } catch (e) {
                errors.push(TurnToHelper.logJobError('Failed to export cancelled orders for locale "' + currentLocale + '"', e));
            } finally {
                TurnToHelper.closeQuietly(orders, 'Failed to close cancelled orders for locale "' + currentLocale + '"', errors);
                TurnToHelper.closeQuietly(fileWriter, 'Failed to close export file for locale "' + currentLocale + '"', errors);
                TurnToHelper.removeEmptyExportFile(orderExportFile, localeRowCount, 'Failed to remove empty export file for locale "' + currentLocale + '"', errors);
            }
        });

        if (errors.length && exportedRowCount === 0) {
            stepFailed = true;
        }
    } catch (exception) {
        stepFailed = true;
        errors.push(TurnToHelper.logJobError('An exception occurred while attempting to export cancelled orders', exception));
    }

    // Files from locales that finished, or failed partway, are still uploaded; only fail the step when errors left no rows exported
    if (stepFailed) {
        return new Status(Status.ERROR, 'ERROR', 'FAILED Export Cancelled Orders completed with ' + errors.length + ' error(s).' + TurnToHelper.summarizeJobErrors(errors));
    }
    if (errors.length) {
        return new Status(Status.OK, 'COMPLETED_WITH_ERRORS', 'Export Cancelled Orders completed with ' + errors.length + ' error(s).' + TurnToHelper.summarizeJobErrors(errors));
    }
    return new Status(Status.OK, 'OK', 'Export Cancelled Orders was successful.');
};
