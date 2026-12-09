'use strict';

/* API Includes */
var Mac = require('dw/crypto/Mac');
var Encoding = require('dw/crypto/Encoding');
var Bytes = require('dw/util/Bytes');

/* Script Includes */
var turnToHelper = require('*/cartridge/scripts/util/TurnToHelperUtil');

/**
 * @description Encodes a string into URL Base64 safe
 * @param {string | dw.util.Bytes} input - data to Encode
 * @returns {string} - encoded Base64 URL safe string
 */
function urlsafeB64Encode(input) {
    var bt = typeof input === 'string' ? new Bytes(input) : input;
    return Encoding.toBase64(bt).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * @description Computes the signature for the TurnTo Request
 * @param {Object} payload - payload of JWT token
 * @param {string} secretKey - key for compute signature
 * @returns {string} - JWT token
 */
function computeJwtToken(payload, secretKey) {
    var header = {
        alg: 'HS256',
        typ: 'JWT'
    };

    var headerStr = JSON.stringify(header);
    var objStr = JSON.stringify(payload);
    var unsignedToken = urlsafeB64Encode(headerStr) + '.' + urlsafeB64Encode(objStr);

    var mac = new Mac(Mac.HMAC_SHA_256);
    var signature = urlsafeB64Encode(mac.digest(unsignedToken, secretKey));
    var jwt = unsignedToken + '.' + signature;
    return jwt;
}

/**
 * @description True when the value is a non-empty string after trimming whitespace
 * @param {*} value - value to check
 * @returns {boolean} - whether the value is a usable string
 */
function isNonEmptyString(value) {
    return typeof value === 'string' && value.replace(/^\s+|\s+$/g, '') !== '';
}

/**
 * @description Nickname for TurnTo when first or last name is missing. Uses the remaining name, or "Customer" if both are empty.
 * @param {string} firstName - profile first name
 * @param {string} lastName - profile last name
 * @returns {string|null} - nickname, or null when both names are present
 */
function getNickname(firstName, lastName) {
    var hasFirstName = isNonEmptyString(firstName);
    var hasLastName = isNonEmptyString(lastName);
    if (hasFirstName && hasLastName) {
        return null;
    }
    if (hasFirstName && firstName.length >= 5) {
        return firstName;
    }
    if (hasLastName && lastName.length >= 5) {
        return lastName;
    }
    return 'Customer';
}

/**
 * Get TurnTo UserData JWT token
 * @description Create TurnTo JWT token
 * @param {dw.customer.Customer} currentCustomer - customer object
 * @returns {string|null} - JWT token
 */
function getUserDataToken(currentCustomer) {
    var turnToKeys = turnToHelper.getLocalizedSitePreferenceFromRequestLocale();
    var turntoAuthKey = turnToKeys && Object.hasOwnProperty.call(turnToKeys, 'turntoAuthKey') ? turnToKeys.turntoAuthKey : null;
    var jwt = null;
    if (
        currentCustomer &&
        currentCustomer.authenticated &&
        currentCustomer.registered &&
        currentCustomer.profile &&
        currentCustomer.profile.customerNo &&
        turntoAuthKey
    ) {
        var firstName = currentCustomer.profile.firstName;
        var lastName = currentCustomer.profile.lastName;
        var data = {
            e: currentCustomer.profile.email,
            ua: currentCustomer.profile.customerNo,
            iss: 'TurnTo',
            exp: Math.floor((Date.now() / 1000) + 86400)
        };
        var nickname = getNickname(firstName, lastName);
        if (nickname) {
            data.nn = nickname;
        } else {
            data.fn = firstName;
            data.ln = lastName;
        }
        jwt = computeJwtToken(data, turntoAuthKey);
    }
    return jwt;
}

/**
 * @description Create TurnTo LoggedInData JWT token
 * @param {dw.customer.Customer} currentCustomer - customer object
 * @returns {string|null} - JWT token
 */
function getLoggedInDataToken(currentCustomer) {
    var turnToKeys = turnToHelper.getLocalizedSitePreferenceFromRequestLocale();
    var turntoAuthKey = turnToKeys && Object.hasOwnProperty.call(turnToKeys, 'turntoAuthKey') ? turnToKeys.turntoAuthKey : null;
    var jwt = null;
    if (
        currentCustomer &&
        currentCustomer.authenticated &&
        currentCustomer.registered &&
        currentCustomer.profile &&
        currentCustomer.profile.customerNo &&
        turntoAuthKey
    ) {
        var data = {
            iss: 'TurnTo',
            exp: Math.floor((Date.now() / 1000) + 86400),
            ua: currentCustomer.profile.customerNo,
            e: currentCustomer.profile.email
        };
        jwt = computeJwtToken(data, turntoAuthKey);
    }
    return jwt;
}

module.exports = {
    getUserDataToken: getUserDataToken,
    getLoggedInDataToken: getLoggedInDataToken
};
