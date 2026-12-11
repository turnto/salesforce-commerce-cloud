'use strict';

/* API Includes */
var Mac = require('dw/crypto/Mac');
var Encoding = require('dw/crypto/Encoding');
var Bytes = require('dw/util/Bytes');
var Resource = require('dw/web/Resource');

/* Script Includes */
var turnToHelper = require('*/cartridge/scripts/util/TurnToHelperUtil');

var MIN_NICKNAME_LENGTH = 5;
var DEFAULT_NICKNAME = 'A shopper';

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
 * @description Trims leading and trailing whitespace from a profile name
 * @param {*} value - profile name, may be null
 * @returns {string} - trimmed name, or an empty string when the value is not a string
 */
function trimName(value) {
    return typeof value === 'string' ? value.replace(/^\s+|\s+$/g, '') : '';
}

/**
 * @description Default nickname from the turnTo resource bundle, so storefronts can override or localize it.
 * Falls back to DEFAULT_NICKNAME when the configured value is shorter than TurnTo's minimum nickname length.
 * @returns {string} - default nickname
 */
function getDefaultNickname() {
    var nickname = trimName(Resource.msg('turnTo.sso.defaultNickname', 'turnTo', DEFAULT_NICKNAME));
    return nickname.length >= MIN_NICKNAME_LENGTH ? nickname : DEFAULT_NICKNAME;
}

/**
 * @description Nickname for TurnTo when first or last name is missing. TurnTo requires nicknames to be at least
 * 5 characters, so the first name is used only when it meets that length; otherwise the default nickname is used.
 * @param {string} firstName - trimmed profile first name
 * @param {string} lastName - trimmed profile last name
 * @returns {string|null} - nickname, or null when both names are present
 */
function getNickname(firstName, lastName) {
    if (firstName && lastName) {
        return null;
    }
    if (firstName.length >= MIN_NICKNAME_LENGTH) {
        return firstName;
    }
    return getDefaultNickname();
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
        var firstName = trimName(currentCustomer.profile.firstName);
        var lastName = trimName(currentCustomer.profile.lastName);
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
    DEFAULT_NICKNAME: DEFAULT_NICKNAME,
    getUserDataToken: getUserDataToken,
    getLoggedInDataToken: getLoggedInDataToken
};
