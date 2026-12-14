'use strict';

var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();
var sinon = require('sinon');

describe('int_turnto_core_v5/cartridge/scripts/util/OrderWriterHelper', function () {
    var formatCalendarSpy;
    var orderWriterHelper;

    function createStrictFileWriter() {
        var chunks = [];
        return {
            write: function (value) {
                if (value === null || value === undefined) {
                    throw new Error('FileWriter.write cannot accept null or undefined');
                }
                chunks.push(String(value));
            },
            getOutput: function () {
                return chunks.join('');
            }
        };
    }

    function createProductLineItem(overrides) {
        var opts = overrides || {};
        var product = {
            isVariant: function () { return false; },
            getName: function () { return Object.prototype.hasOwnProperty.call(opts, 'name') ? opts.name : 'Test Shoe'; },
            getID: function () { return Object.prototype.hasOwnProperty.call(opts, 'id') ? opts.id : 'SKU-123'; },
            getImage: function () { return null; }
        };
        return {
            getProduct: function () { return product; },
            getAdjustedNetPrice: function () {
                return {
                    getValue: function () { return 49.99; }
                };
            },
            getShipment: function () {
                return {
                    getCreationDate: function () { return new Date('2025-05-01T20:50:15Z'); }
                };
            }
        };
    }

    function createOrder(overrides) {
        var opts = overrides || {};
        var items = opts.items || [createProductLineItem()];
        items.size = function () { return items.length; };
        return {
            getAllProductLineItems: function () { return items; },
            getOrderNo: function () { return Object.prototype.hasOwnProperty.call(opts, 'orderNo') ? opts.orderNo : '00001001'; },
            getCreationDate: function () { return new Date('2025-05-01T20:50:15Z'); },
            getCustomerEmail: function () { return Object.prototype.hasOwnProperty.call(opts, 'email') ? opts.email : 'buyer@example.com'; },
            getBillingAddress: function () {
                return Object.prototype.hasOwnProperty.call(opts, 'billingAddress') ? opts.billingAddress : {
                    getPostalCode: function () { return '10001'; },
                    getFirstName: function () { return 'Jane'; },
                    getLastName: function () { return 'Doe'; }
                };
            }
        };
    }

    beforeEach(function () {
        global.empty = function (val) {
            return val === null || val === undefined || val === '';
        };
        formatCalendarSpy = sinon.stub().returns('2025-05-01 20:50:15');
        orderWriterHelper = proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/util/OrderWriterHelper', {
            'dw/system/Site': {
                getCurrent: function () {
                    return {
                        getCustomPreferenceValue: function () { return true; }
                    };
                }
            },
            'dw/web/URLUtils': {
                http: function (action, param, pid) {
                    return 'https://example.com/' + action + '?' + param + '=' + pid;
                }
            },
            'dw/util/Calendar': function (date) {
                this.date = date;
            },
            'dw/util/StringUtils': {
                formatCalendar: formatCalendarSpy
            },
            '*/cartridge/scripts/util/TurnToHelperUtil': proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/util/TurnToHelperUtil', {
                'dw/system/Site': {},
                'dw/catalog/ProductMgr': {},
                'dw/util/HashMap': function () {},
                'dw/system/Logger': {},
                'dw/web/URLUtils': {}
            })
        });
    });

    afterEach(function () {
        delete global.empty;
    });

    it('writes empty fields instead of null when billingAddress is null', function () {
        var writer = createStrictFileWriter();
        var order = createOrder({ billingAddress: null });

        orderWriterHelper.writeOrderData(order, writer, 'en_US');

        var cols = writer.getOutput().replace(/\n$/, '').split('\t');
        assert.equal(cols[0], '00001001');
        assert.equal(cols[6], '');
        assert.equal(cols[7], '');
        assert.equal(cols[8], '');
    });

    it('writes empty fields when billingAddress properties or customer email are null', function () {
        var writer = createStrictFileWriter();
        var order = createOrder({
            email: null,
            billingAddress: {
                getPostalCode: function () { return null; },
                getFirstName: function () { return null; },
                getLastName: function () { return null; }
            }
        });

        orderWriterHelper.writeOrderData(order, writer, 'en_US');

        var cols = writer.getOutput().replace(/\n$/, '').split('\t');
        assert.equal(cols[2], '');
        assert.equal(cols[6], '');
        assert.equal(cols[7], '');
        assert.equal(cols[8], '');
    });

    it('formats order and delivery timestamps using 24-hour HH format', function () {
        var writer = createStrictFileWriter();
        orderWriterHelper.writeOrderData(createOrder(), writer, 'en_US');

        assert.isTrue(formatCalendarSpy.calledTwice);
        assert.equal(formatCalendarSpy.firstCall.args[1], 'yyyy-MM-dd HH:mm:ss');
        assert.equal(formatCalendarSpy.secondCall.args[1], 'yyyy-MM-dd HH:mm:ss');
    });

    it('writes a complete 17-column row terminated by a newline', function () {
        var writer = createStrictFileWriter();
        orderWriterHelper.writeOrderData(createOrder(), writer, 'en_US');

        var output = writer.getOutput();
        assert.match(output, /\n$/);
        var cols = output.replace(/\n$/, '').split('\t');
        assert.lengthOf(cols, 17);
        assert.equal(cols[9], 'SKU-123');
        assert.equal(cols[10], '49.99');
        assert.equal(cols[14], '2025-05-01 20:50:15');
        assert.equal(cols[16], 'en_US');
    });

    it('replaces tabs and line breaks in values with a space and leaves quotes untouched', function () {
        var writer = createStrictFileWriter();
        var order = createOrder({
            items: [createProductLineItem({ name: '12" Pizza\tPan\r\nLarge' })]
        });

        orderWriterHelper.writeOrderData(order, writer, 'en_US');

        var output = writer.getOutput();
        var lines = output.replace(/\n$/, '').split('\n');
        assert.lengthOf(lines, 1);
        var cols = lines[0].split('\t');
        assert.lengthOf(cols, 17);
        assert.equal(cols[3], '12" Pizza Pan Large');
    });

    it('writes nothing for an order when a later line item throws', function () {
        var writer = createStrictFileWriter();
        var failingItem = createProductLineItem({ id: 'SKU-456' });
        failingItem.getAdjustedNetPrice = function () { throw new Error('price unavailable'); };
        var order = createOrder({ items: [createProductLineItem(), failingItem] });

        assert.throws(function () {
            orderWriterHelper.writeOrderData(order, writer, 'en_US');
        }, 'price unavailable');
        assert.equal(writer.getOutput(), '');
    });

    it('writes one row per line item for a multi-item order', function () {
        var writer = createStrictFileWriter();
        var order = createOrder({ items: [createProductLineItem(), createProductLineItem({ id: 'SKU-456' })] });

        var rowsWritten = orderWriterHelper.writeOrderData(order, writer, 'en_US');

        var lines = writer.getOutput().replace(/\n$/, '').split('\n');
        assert.equal(rowsWritten, 2);
        assert.lengthOf(lines, 2);
        assert.equal(lines[0].split('\t')[9], 'SKU-123');
        assert.equal(lines[1].split('\t')[9], 'SKU-456');
    });

    it('returns 0 and writes nothing when no line item has a product', function () {
        var writer = createStrictFileWriter();
        var item = createProductLineItem();
        item.getProduct = function () { return null; };
        var order = createOrder({ items: [item] });

        assert.equal(orderWriterHelper.writeOrderData(order, writer, 'en_US'), 0);
        assert.equal(orderWriterHelper.writeCancelledOrderData(order, writer), 0);
        assert.equal(writer.getOutput(), '');
    });

    it('writes nothing for a line item that throws mid-row', function () {
        var writer = createStrictFileWriter();
        var item = createProductLineItem();
        item.getAdjustedNetPrice = function () { throw new Error('price unavailable'); };

        assert.throws(function () {
            orderWriterHelper.writeOrderData(createOrder({ items: [item] }), writer, 'en_US');
        }, 'price unavailable');
        assert.equal(writer.getOutput(), '');
    });

    it('writes cancelled order rows without passing null to FileWriter', function () {
        var writer = createStrictFileWriter();
        orderWriterHelper.writeCancelledOrderData(createOrder({ orderNo: null }), writer);

        assert.equal(writer.getOutput(), '\tSKU-123\n');
    });

    it('writes nothing for a cancelled order when a later line item throws', function () {
        var writer = createStrictFileWriter();
        var failingItem = createProductLineItem();
        failingItem.getProduct = function () { throw new Error('product lookup failed'); };
        var order = createOrder({ items: [createProductLineItem(), failingItem] });

        assert.throws(function () {
            orderWriterHelper.writeCancelledOrderData(order, writer);
        }, 'product lookup failed');
        assert.equal(writer.getOutput(), '');
    });
});
