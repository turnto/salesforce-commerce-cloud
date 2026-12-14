'use strict';

/*
 * Order Helper to write order and product data
 *
 */

var Site = require('dw/system/Site');
var URLUtils = require('dw/web/URLUtils');
var Calendar = require('dw/util/Calendar');
var StringUtils = require('dw/util/StringUtils');

/* Script Modules */
var TurnToHelper = require('*/cartridge/scripts/util/TurnToHelperUtil');

/**
 * Replaces tabs and line breaks with a space so a value cannot split a row in the line-oriented TSV feed.
 * Unlike TurnToHelper.sanitizeStr, empty values stay empty and other whitespace is preserved.
 * @param {*} value - column value
 * @returns {string} - value safe to write as a single TSV field
 */
function toTsvField(value) {
    return value == null ? '' : String(value).replace(/[\t\r\n]+/g, ' ');
}

/**
 * @param {Array} columns - column values for one row
 * @returns {string} - tab-delimited row terminated by a newline
 */
function toTsvRow(columns) {
    return columns.map(toTsvField).join('\t') + '\n';
}

var OrderWriterHelper = {
    /**
	 * @function
	 * @name writeOrderData
	 * @param {dw.order.Order} order - order
	 * @param {dw.io.FileWriter} fileWriter - file writer
	 * @param {string} currentLocale - The name of the localized
	 * @returns {number} - number of product rows written; 0 when the order has no exportable line items
	 */
    writeOrderData: function (order, fileWriter, currentLocale) {
        // Get all product line items for the order
        var products = order.getAllProductLineItems();

        var useVariants = Site.getCurrent().getCustomPreferenceValue('turntoUseVariants') === true;

        // Build every row for the order before writing so a failing line item cannot leave a partial order in the file
        var rows = [];

        for (var i = 0; i < products.size(); i++) {
            var productLineItem = products[i];
            var product = productLineItem.getProduct();
            if (!empty(product)) {
                if (product.isVariant() && !useVariants) {
                    product = product.getVariationModel().getMaster();
                }

                var columns = [];

                // ORDERID
                columns.push(TurnToHelper.replaceNull(order.getOrderNo(), ''));

                // ORDERDATE
                // Format: 2011-08-25 20:50:15
                var creationDate = order.getCreationDate();
                columns.push(StringUtils.formatCalendar(new Calendar(creationDate), 'yyyy-MM-dd HH:mm:ss'));

                // EMAIL
                columns.push(TurnToHelper.replaceNull(order.getCustomerEmail(), ''));

                // ITEMTITLE
                columns.push(TurnToHelper.replaceNull(product.getName(), ''));

                // ITEMURL
                columns.push(URLUtils.http('Product-Show', 'pid', product.getID()).toString());

                // ITEMLINEID
                columns.push('');

                // ZIP
                var billingAddress = order.getBillingAddress();
                columns.push(billingAddress ? TurnToHelper.replaceNull(billingAddress.getPostalCode(), '') : '');

                // FIRSTNAME
                columns.push(billingAddress ? TurnToHelper.replaceNull(billingAddress.getFirstName(), '') : '');

                // LASTNAME
                columns.push(billingAddress ? TurnToHelper.replaceNull(billingAddress.getLastName(), '') : '');

                // SKU
                columns.push(TurnToHelper.replaceNull(product.getID(), ''));

                // PRICE
                columns.push(productLineItem.getAdjustedNetPrice().getValue().toString());

                // ITEMIMAGEURL
                var image = product.getImage('hi-res', 0);
                if (image == null) {
                    image = product.getImage('large', 0);
                }
                if (image == null) {
                    image = product.getImage('medium', 0);
                }
                if (image == null) {
                    image = product.getImage('small', 0);
                }
                if (image == null) {
                    image = product.getImage('swatch', 0);
                }

                columns.push(image != null ? image.getAbsURL().toString() : '');

                // TEASERSHOWN
                columns.push('');

                // TEASERCLICKED
                columns.push('');

                // DELIVERYDATE
                var shipment = productLineItem.getShipment();
                var deliveryDateString = '';
                if (shipment) {
                    var deliveryDate = shipment.getCreationDate();
                    deliveryDateString = StringUtils.formatCalendar(new Calendar(deliveryDate), 'yyyy-MM-dd HH:mm:ss');
                }
                columns.push(deliveryDateString);

                // NICKNAME
                columns.push('');

                // LOCALE
                columns.push(TurnToHelper.replaceNull(currentLocale, ''));

                rows.push(toTsvRow(columns));
            }
        }

        if (rows.length) {
            fileWriter.write(rows.join(''));
        }
        return rows.length;
    },

    /**
     * @function
     * @name writeCancelledOrderData
     * @param {dw.order.Order} order - order
     * @param {dw.io.FileWriter} fileWriter - file writer
     * @returns {number} - number of product rows written; 0 when the order has no exportable line items
     */
    writeCancelledOrderData: function (order, fileWriter) {
        // Get all product line items for the order
        var products = order.getAllProductLineItems();

        var useVariants = Site.getCurrent().getCustomPreferenceValue('turntoUseVariants') === true;

        // Build every row for the order before writing so a failing line item cannot leave a partial order in the file
        var rows = [];

        for (var i = 0; i < products.size(); i++) {
            var productLineItem = products[i];
            var product = productLineItem.getProduct();
            if (!empty(product)) {
                if (product.isVariant() && !useVariants) {
                    product = product.getVariationModel().getMaster();
                }

                // ORDERID, SKU
                rows.push(toTsvRow([order.getOrderNo(), product.getID()]));
            }
        }

        if (rows.length) {
            fileWriter.write(rows.join(''));
        }
        return rows.length;
    }
};

module.exports = OrderWriterHelper;
