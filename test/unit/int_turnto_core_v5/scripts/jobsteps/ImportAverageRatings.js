'use strict';

var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();
var sinon = require('sinon');

function createXmlNode(attrs, textValue) {
    return {
        attribute: function (name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : '';
        },
        text: function () {
            return {
                toString: function () {
                    return textValue;
                }
            };
        }
    };
}

describe('int_turnto_core_v5/cartridge/scripts/jobsteps/ImportAverageRatings', function () {
    var productsBySku;
    var existingFiles;
    var nodesByLocale;
    var allowedLocales;
    var loggerMock;
    var transactionMock;
    var archivedTargets;
    var readerCloseCount;
    var xmlCloseCount;
    var createdDirs;
    var failingLocales;
    var loggedJobErrors;

    function StatusMock(status, code, message) {
        this.status = status;
        this.code = code;
        this.message = message;
    }
    StatusMock.OK = 0;
    StatusMock.ERROR = 1;

    function loadTurnToHelper() {
        var helper = proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/util/TurnToHelperUtil', {
            'dw/system/Site': {},
            'dw/catalog/ProductMgr': {},
            'dw/util/HashMap': function () {},
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function (pattern, message) { loggedJobErrors.push(message); }
                    };
                }
            },
            'dw/web/URLUtils': {}
        });
        helper.getAllowedLocales = function () { return allowedLocales; };
        return helper;
    }

    function loadJobStep() {
        var currentLocale = null;

        function FileMock(path) {
            this.fullPath = path;
        }
        FileMock.IMPEX = '/impex';
        FileMock.SEPARATOR = '/';
        FileMock.prototype.exists = function () {
            return existingFiles.indexOf(this.fullPath) !== -1;
        };
        FileMock.prototype.mkdirs = function () {
            createdDirs.push(this.fullPath);
            existingFiles.push(this.fullPath);
            return true;
        };
        FileMock.prototype.getName = function () {
            var parts = this.fullPath.split('/');
            return parts[parts.length - 1];
        };
        FileMock.prototype.renameTo = function (targetFile) {
            archivedTargets.push({ from: this.fullPath, to: targetFile.fullPath });
            return true;
        };

        function FileReaderMock() {
            this.closed = false;
        }
        FileReaderMock.prototype.close = function () {
            readerCloseCount++;
            this.closed = true;
        };

        function XMLStreamReaderMock() {
            this.nodes = nodesByLocale[currentLocale] || [];
            this.index = 0;
            this.closed = false;
        }
        XMLStreamReaderMock.prototype.hasNext = function () {
            if (failingLocales.indexOf(currentLocale) !== -1) {
                throw new Error('malformed XML');
            }
            return this.index < this.nodes.length;
        };
        XMLStreamReaderMock.prototype.next = function () {
            return 'START_ELEMENT';
        };
        XMLStreamReaderMock.prototype.getLocalName = function () {
            return 'product';
        };
        XMLStreamReaderMock.prototype.readXMLObject = function () {
            var node = this.nodes[this.index];
            this.index++;
            return node;
        };
        XMLStreamReaderMock.prototype.close = function () {
            xmlCloseCount++;
            this.closed = true;
        };

        global.request = {
            setLocale: function (locale) {
                currentLocale = locale;
            }
        };
        global.empty = function (val) {
            return val === null || val === undefined || val === '';
        };

        return proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/jobsteps/ImportAverageRatings', {
            'dw/io/File': FileMock,
            'dw/io/FileReader': FileReaderMock,
            'dw/io/XMLStreamReader': XMLStreamReaderMock,
            'dw/io/XMLStreamConstants': { START_ELEMENT: 'START_ELEMENT' },
            'dw/catalog/ProductMgr': {
                getProduct: function (sku) {
                    return productsBySku[sku] || null;
                }
            },
            'dw/system/Logger': loggerMock,
            'dw/system/Transaction': transactionMock,
            'dw/system/Status': StatusMock,
            '*/cartridge/scripts/util/TurnToHelperUtil': loadTurnToHelper()
        });
    }

    beforeEach(function () {
        productsBySku = {};
        existingFiles = ['/impex/TurnTo/Archive', '/impex/TurnTo/en_US/ratings.xml'];
        nodesByLocale = { en_US: [] };
        allowedLocales = ['en_US'];
        archivedTargets = [];
        createdDirs = [];
        failingLocales = [];
        loggedJobErrors = [];
        readerCloseCount = 0;
        xmlCloseCount = 0;
        loggerMock = {
            info: sinon.spy(),
            error: sinon.spy()
        };
        transactionMock = {
            begin: sinon.spy(),
            commit: sinon.spy(),
            rollback: sinon.spy()
        };
    });

    afterEach(function () {
        delete global.request;
        delete global.empty;
    });

    it('preserves feed rating precision and imports all provided counts', function () {
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '12', related_review_count: '3', comment_count: '4' }, '4.63')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.OK);
        assert.equal(productsBySku['SKU-1'].custom.turntoAverageRating, 4.63);
        assert.equal(productsBySku['SKU-1'].custom.turntoReviewCount, 12);
        assert.equal(productsBySku['SKU-1'].custom.turntoRelatedReviewCount, 3);
        assert.equal(productsBySku['SKU-1'].custom.turntoCommentCount, 4);
    });

    it('imports products when optional count attributes are omitted from the feed', function () {
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: { turntoCommentCount: 7 } };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '10' }, '4.5')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.OK);
        assert.equal(productsBySku['SKU-1'].custom.turntoAverageRating, 4.5);
        assert.equal(productsBySku['SKU-1'].custom.turntoReviewCount, 10);
        assert.isUndefined(productsBySku['SKU-1'].custom.turntoRelatedReviewCount);
        assert.equal(productsBySku['SKU-1'].custom.turntoCommentCount, 7);
    });

    it('rejects out-of-range, non-finite, or malformed ratings without updating the product', function () {
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        productsBySku['SKU-2'] = { ID: 'SKU-2', custom: {} };
        productsBySku['SKU-3'] = { ID: 'SKU-3', custom: {} };
        productsBySku['SKU-4'] = { ID: 'SKU-4', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '1', related_review_count: '0', comment_count: '0' }, 'Infinity'),
            createXmlNode({ sku: 'SKU-2', review_count: '1', related_review_count: '0', comment_count: '0' }, '5.5'),
            createXmlNode({ sku: 'SKU-3', review_count: '1', related_review_count: '0', comment_count: '0' }, '-0.5'),
            createXmlNode({ sku: 'SKU-4', review_count: '1', related_review_count: '0', comment_count: '0' }, '4.2abc')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.ERROR);
        assert.isTrue(transactionMock.begin.notCalled);
    });

    it('rejects malformed or negative count attributes when present', function () {
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        productsBySku['SKU-2'] = { ID: 'SKU-2', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '12abc', related_review_count: '0', comment_count: '0' }, '4.0'),
            createXmlNode({ sku: 'SKU-2', review_count: '1', related_review_count: '0', comment_count: '-1' }, '4.0')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.ERROR);
        assert.isTrue(transactionMock.begin.notCalled);
    });

    it('records an error when a product node has an empty sku', function () {
        nodesByLocale.en_US = [
            createXmlNode({ review_count: '1' }, '4.5')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.ERROR);
        assert.isTrue(transactionMock.begin.notCalled);
    });

    it('archives per locale and does not double-close readers across locales', function () {
        allowedLocales = ['en_US', 'fr_FR'];
        existingFiles = ['/impex/TurnTo/Archive', '/impex/TurnTo/en_US/ratings.xml'];
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '2' }, '3.8')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.OK);
        assert.equal(readerCloseCount, 1);
        assert.equal(xmlCloseCount, 1);
        assert.deepEqual(archivedTargets, [
            { from: '/impex/TurnTo/en_US/ratings.xml', to: '/impex/TurnTo/Archive/en_US/ratings.xml' }
        ]);
    });

    it('returns OK but names locales with no import file in the status message', function () {
        allowedLocales = ['en_US', 'fr_FR'];
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '2' }, '3.8')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: true });

        assert.equal(status.status, StatusMock.OK);
        assert.include(status.message, 'No import file found for locale(s): fr_FR.');
        assert.notInclude(status.message, 'en_US');
    });

    it('always logs product errors and lists them in the status message when logging is disabled', function () {
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '1' }, 'bad'),
            createXmlNode({ sku: 'MISSING', review_count: '1' }, '4.0')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', ProductNotFoundStatus: 'ERROR', isLoggingEnable: false });

        assert.equal(status.status, StatusMock.ERROR);
        assert.lengthOf(loggedJobErrors, 2);
        assert.include(status.message, 'completed with 2 error(s).');
        assert.include(status.message, 'sku=SKU-1');
        assert.include(status.message, 'sku=MISSING');
        assert.isTrue(loggerMock.info.notCalled);
    });

    it('continues to the next locale when a file fails to parse and leaves the failed file unarchived', function () {
        allowedLocales = ['de_DE', 'en_US'];
        existingFiles = ['/impex/TurnTo/Archive', '/impex/TurnTo/de_DE/ratings.xml', '/impex/TurnTo/en_US/ratings.xml'];
        failingLocales = ['de_DE'];
        productsBySku['SKU-1'] = { ID: 'SKU-1', custom: {} };
        nodesByLocale.en_US = [
            createXmlNode({ sku: 'SKU-1', review_count: '2' }, '3.8')
        ];

        var jobStep = loadJobStep();
        var status = jobStep.Run({ ImportFileName: 'ratings.xml', isLoggingEnable: false });

        assert.equal(status.status, StatusMock.ERROR);
        assert.include(status.message, 'de_DE');
        assert.include(status.message, 'malformed XML');
        assert.equal(productsBySku['SKU-1'].custom.turntoAverageRating, 3.8);
        assert.equal(readerCloseCount, 2);
        assert.equal(xmlCloseCount, 2);
        assert.deepEqual(archivedTargets, [
            { from: '/impex/TurnTo/en_US/ratings.xml', to: '/impex/TurnTo/Archive/en_US/ratings.xml' }
        ]);
    });
});
