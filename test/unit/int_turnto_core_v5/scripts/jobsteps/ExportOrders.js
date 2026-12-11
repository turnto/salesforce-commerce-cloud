'use strict';

var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();

describe('int_turnto_core_v5/cartridge/scripts/jobsteps order exports', function () {
    var ordersByLocale;
    var failingOrderNos;
    var searchErrorLocales;
    var writers;
    var iterators;
    var loggedErrors;
    var failIteratorClose;
    var removedFiles;
    var noRowOrderNos;

    function StatusMock(status, code, message) {
        this.status = status;
        this.code = code;
        this.message = message;
    }
    StatusMock.OK = 0;
    StatusMock.ERROR = 1;

    function FileMock(path) {
        this.path = path;
    }
    FileMock.IMPEX = 'IMPEX';
    FileMock.SEPARATOR = '/';
    FileMock.getRootDirectory = function () {
        return { getFullPath: function () { return '/impex'; } };
    };
    FileMock.prototype.exists = function () { return true; };
    FileMock.prototype.getFullPath = function () { return this.path; };
    FileMock.prototype.remove = function () {
        var path = this.path;
        var writer = writers.filter(function (w) { return w.file.path === path; })[0];
        removedFiles.push({ path: path, writerClosed: !!writer && writer.closeCount > 0 });
        return true;
    };

    function FileWriterMock(file) {
        this.file = file;
        this.lines = [];
        this.closeCount = 0;
        writers.push(this);
    }
    FileWriterMock.prototype.writeLine = function (line) { this.lines.push(line); };
    FileWriterMock.prototype.close = function () { this.closeCount++; };

    function createIterator(orderNos) {
        var index = 0;
        var iterator = {
            count: orderNos.length,
            closeCount: 0,
            hasNext: function () { return index < orderNos.length; },
            next: function () {
                var orderNo = orderNos[index++];
                return { getOrderNo: function () { return orderNo; } };
            },
            close: function () {
                iterator.closeCount++;
                if (failIteratorClose) {
                    throw new Error('iterator close failed');
                }
            }
        };
        iterators.push(iterator);
        return iterator;
    }

    function writeOrder(order, fileWriter) {
        if (failingOrderNos.indexOf(order.getOrderNo()) !== -1) {
            throw new Error('bad order data');
        }
        if (noRowOrderNos.indexOf(order.getOrderNo()) !== -1) {
            return 0;
        }
        fileWriter.writeLine(order.getOrderNo());
        return 1;
    }

    function loadTurnToHelper() {
        var helper = proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/util/TurnToHelperUtil', {
            'dw/system/Site': {},
            'dw/catalog/ProductMgr': {},
            'dw/util/HashMap': function () {},
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function (pattern, message) { loggedErrors.push(message); }
                    };
                }
            },
            'dw/web/URLUtils': {}
        });
        helper.getAllowedLocales = function () { return Object.keys(ordersByLocale); };
        return helper;
    }

    function loadJobStep(name) {
        return proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/jobsteps/' + name, {
            'dw/system/Site': {
                getCurrent: function () {
                    return {
                        ID: 'TestSite',
                        getCustomPreferenceValue: function () {
                            return { toDateString: function () { return '2025-01-01'; } };
                        }
                    };
                }
            },
            'dw/io/File': FileMock,
            'dw/io/FileWriter': FileWriterMock,
            'dw/order/Order': { ORDER_STATUS_CANCELLED: 6, ORDER_STATUS_FAILED: 8 },
            'dw/order/OrderMgr': {
                searchOrders: function (query, sort, date, locale) {
                    if (searchErrorLocales.indexOf(locale) !== -1) {
                        throw new Error('search failed');
                    }
                    return createIterator(ordersByLocale[locale] || []);
                }
            },
            'dw/util/Calendar': (function () {
                function CalendarMock() {}
                CalendarMock.DAY_OF_YEAR = 6;
                CalendarMock.prototype.add = function () {};
                CalendarMock.prototype.getTime = function () { return new Date(); };
                return CalendarMock;
            }()),
            'dw/system/Status': StatusMock,
            '*/cartridge/scripts/util/TurnToHelperUtil': loadTurnToHelper(),
            '*/cartridge/scripts/util/OrderWriterHelper': {
                writeOrderData: writeOrder,
                writeCancelledOrderData: writeOrder
            }
        });
    }

    beforeEach(function () {
        ordersByLocale = {};
        failingOrderNos = [];
        searchErrorLocales = [];
        writers = [];
        iterators = [];
        loggedErrors = [];
        failIteratorClose = false;
        removedFiles = [];
        noRowOrderNos = [];
        global.empty = function (val) {
            return val === null || val === undefined || val === '';
        };
        global.request = { setLocale: function () {} };
    });

    afterEach(function () {
        delete global.empty;
        delete global.request;
    });

    ['ExportHistoricalOrders', 'ExportHistoricalOrdersByDate', 'ExportCancelledOrders'].forEach(function (name) {
        describe(name, function () {
            it('returns OK and closes every writer and iterator once when all orders succeed', function () {
                ordersByLocale = { en_US: ['1', '2'], fr_FR: ['3'] };

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.lengthOf(writers, 2);
                writers.forEach(function (writer) { assert.equal(writer.closeCount, 1); });
                iterators.forEach(function (iterator) { assert.equal(iterator.closeCount, 1); });
            });

            it('continues past a failing order, writes the rest, and returns OK with COMPLETED_WITH_ERRORS naming the order', function () {
                ordersByLocale = { en_US: ['1', '2', '3'] };
                failingOrderNos = ['2'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'COMPLETED_WITH_ERRORS');
                assert.include(status.message, 'completed with 1 error(s).');
                assert.include(status.message, 'order 2');
                assert.deepEqual(writers[0].lines.slice(1), ['1', '3']);
                assert.equal(writers[0].closeCount, 1);
                assert.lengthOf(loggedErrors, 1);
            });

            it('continues to the next locale when one locale fails and returns OK with COMPLETED_WITH_ERRORS', function () {
                ordersByLocale = { en_US: ['1'], de_DE: [], fr_FR: ['3'] };
                searchErrorLocales = ['de_DE'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'COMPLETED_WITH_ERRORS');
                assert.include(status.message, 'de_DE');
                assert.lengthOf(writers, 2);
                writers.forEach(function (writer) { assert.equal(writer.closeCount, 1); });
                iterators.forEach(function (iterator) { assert.equal(iterator.closeCount, 1); });
            });

            it('returns ERROR when every locale fails', function () {
                ordersByLocale = { en_US: ['1'], fr_FR: ['2'] };
                searchErrorLocales = ['en_US', 'fr_FR'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.ERROR);
                assert.equal(status.code, 'ERROR');
                assert.include(status.message, 'completed with 2 error(s).');
                assert.lengthOf(writers, 0);
            });

            it('still closes the file writer when closing the order iterator throws', function () {
                ordersByLocale = { en_US: ['1'], fr_FR: ['2'] };
                failIteratorClose = true;

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'COMPLETED_WITH_ERRORS');
                assert.lengthOf(writers, 2);
                writers.forEach(function (writer) { assert.equal(writer.closeCount, 1); });
            });

            it('returns ERROR when the only locale with orders fails and the other locales have no orders', function () {
                ordersByLocale = { en_US: ['1', '2'], de_DE: [], fr_FR: [] };
                searchErrorLocales = ['en_US'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.ERROR);
                assert.equal(status.code, 'ERROR');
                assert.include(status.message, 'en_US');
                assert.lengthOf(writers, 0);
            });

            it('returns ERROR and removes the header-only file when every order fails to write', function () {
                ordersByLocale = { en_US: ['1', '2'], fr_FR: [] };
                failingOrderNos = ['1', '2'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.ERROR);
                assert.equal(status.code, 'ERROR');
                assert.include(status.message, 'completed with 2 error(s).');
                assert.lengthOf(removedFiles, 1);
                assert.include(removedFiles[0].path, 'en_US');
                assert.isTrue(removedFiles[0].writerClosed, 'file is removed only after its writer is closed');
            });

            it('removes only the empty locale file and keeps files that received orders', function () {
                ordersByLocale = { en_US: ['1'], fr_FR: ['2'] };
                failingOrderNos = ['1'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'COMPLETED_WITH_ERRORS');
                assert.lengthOf(removedFiles, 1);
                assert.include(removedFiles[0].path, 'en_US');
            });

            it('removes the file and returns OK when orders exist but none produce a row', function () {
                ordersByLocale = { en_US: ['1', '2'] };
                noRowOrderNos = ['1', '2'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'OK');
                assert.lengthOf(removedFiles, 1);
            });

            it('returns ERROR when the only orders that did not fail produced no rows', function () {
                ordersByLocale = { en_US: ['1', '2'] };
                failingOrderNos = ['1'];
                noRowOrderNos = ['2'];

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.ERROR);
                assert.lengthOf(removedFiles, 1);
            });

            it('does not remove files when every order is written', function () {
                ordersByLocale = { en_US: ['1', '2'], fr_FR: ['3'] };

                loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.lengthOf(removedFiles, 0);
            });

            it('returns OK when no locale has orders to export', function () {
                ordersByLocale = { en_US: [], fr_FR: [] };

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'OK');
                assert.lengthOf(writers, 0);
            });

            it('caps the number of errors included in the status message', function () {
                var orderNos = [];
                for (var i = 1; i <= 25; i++) {
                    orderNos.push(String(i));
                }
                ordersByLocale = { en_US: orderNos.concat(['good']) };
                failingOrderNos = orderNos;

                var status = loadJobStep(name).Run({ ExportFileName: 'orders' });

                assert.equal(status.status, StatusMock.OK);
                assert.equal(status.code, 'COMPLETED_WITH_ERRORS');
                assert.include(status.message, 'completed with 25 error(s).');
                assert.include(status.message, 'and 15 more error(s)');
                assert.notInclude(status.message, 'order 11 ');
                assert.lengthOf(loggedErrors, 25);
            });
        });
    });
});
