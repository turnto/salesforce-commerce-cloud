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

var OrderWriterHelper = {
    /**
	 * @function
	 * @name writeOrderData
	 * @param {dw.order.Order} order - order
	 * @param {dw.io.FileWriter} fileWriter - file writer
	 * @param {string} currentLocale - The name of the localized
	 */
    writeOrderData: function (order, fileWriter, currentLocale) {
        // Get all product line items for the order
        var products = order.getAllProductLineItems();

        var useVariants = Site.getCurrent().getCustomPreferenceValue('turntoUseVariants') === true;

        for (var i = 0; i < products.size(); i++) {
            var productLineItem = products[i];
            var product = productLineItem.getProduct();
            if (!empty(product)) {
                if (product.isVariant() && !useVariants) {
                    product = product.getVariationModel().getMaster();
                }

                // Build the full row before writing so a failure mid-row cannot leave a partial line in the file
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

                fileWriter.write(columns.map(TurnToHelper.escapeTsvValue).join('\t') + '\n');
            }
        }
    },

    /**
     * @function
     * @name writeCancelledOrderData
     * @param {dw.order.Order} order - order
     * @param {dw.io.FileWriter} fileWriter - file writer
     */
    writeCancelledOrderData: function (order, fileWriter) {
        // Get all product line items for the order
        var products = order.getAllProductLineItems();

        var useVariants = Site.getCurrent().getCustomPreferenceValue('turntoUseVariants') === true;

        for (var i = 0; i < products.size(); i++) {
            var productLineItem = products[i];
            var product = productLineItem.getProduct();
            if (!empty(product)) {
                if (product.isVariant() && !useVariants) {
                    product = product.getVariationModel().getMaster();
                }

                // ORDERID, SKU
                fileWriter.write(TurnToHelper.escapeTsvValue(TurnToHelper.replaceNull(order.getOrderNo(), '')) + '\t' +
                    TurnToHelper.escapeTsvValue(TurnToHelper.replaceNull(product.getID(), '')) + '\n');
            }
        }
    }
};

module.exports = OrderWriterHelper;
