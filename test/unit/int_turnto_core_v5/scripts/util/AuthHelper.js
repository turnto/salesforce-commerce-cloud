'use strict';

var assert = require('chai').assert;
var crypto = require('crypto');
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();

var AUTH_KEY = 'test-auth-key';

function MacMock() {}
MacMock.HMAC_SHA_256 = 'HmacSHA256';
MacMock.prototype.digest = function (input, key) {
    return crypto.createHmac('sha256', key).update(input).digest();
};

function BytesMock(str) {
    return Buffer.from(str, 'utf8');
}

var encodingMock = {
    toBase64: function (bytes) {
        return bytes.toString('base64');
    }
};

function loadAuthHelper(turnToKeys, resourceMessages) {
    return proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/util/AuthHelper', {
        'dw/crypto/Mac': MacMock,
        'dw/crypto/Encoding': encodingMock,
        'dw/util/Bytes': BytesMock,
        'dw/web/Resource': {
            msg: function (key, bundle, defaultValue) {
                return resourceMessages && Object.hasOwnProperty.call(resourceMessages, key) ? resourceMessages[key] : defaultValue;
            }
        },
        '*/cartridge/scripts/util/TurnToHelperUtil': {
            getLocalizedSitePreferenceFromRequestLocale: function () {
                return turnToKeys;
            }
        }
    });
}

function decodePayload(jwt) {
    var payload = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
}

function createCustomer() {
    return {
        authenticated: true,
        registered: true,
        profile: {
            customerNo: '00012345',
            firstName: 'Jane',
            lastName: 'Doe',
            email: 'jane@example.com'
        }
    };
}

describe('int_turnto_core_v5/cartridge/scripts/util/AuthHelper', function () {
    describe('getUserDataToken', function () {
        it('identifies the user by their customer number', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });

            var payload = decodePayload(authHelper.getUserDataToken(createCustomer()));

            assert.equal(payload.ua, '00012345');
        });

        it('sends the first and last name without a nickname', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });

            var payload = decodePayload(authHelper.getUserDataToken(createCustomer()));

            assert.equal(payload.fn, 'Jane');
            assert.equal(payload.ln, 'Doe');
            assert.notProperty(payload, 'nn');
        });

        it('sends only the first name as the nickname when the last name is empty', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var customer = createCustomer();
            customer.profile.firstName = 'Sarah';
            customer.profile.lastName = '';

            var payload = decodePayload(authHelper.getUserDataToken(customer));

            assert.notProperty(payload, 'fn');
            assert.notProperty(payload, 'ln');
            assert.equal(payload.nn, 'Sarah');
        });

        it('uses the default nickname instead of the last name when the first name is empty', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var customer = createCustomer();
            customer.profile.firstName = null;
            customer.profile.lastName = 'Miller';

            var payload = decodePayload(authHelper.getUserDataToken(customer));

            assert.notProperty(payload, 'fn');
            assert.notProperty(payload, 'ln');
            assert.equal(payload.nn, authHelper.DEFAULT_NICKNAME);
        });

        it('uses the default nickname when the first name is shorter than 5 characters', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var customer = createCustomer();
            customer.profile.lastName = '';

            var payload = decodePayload(authHelper.getUserDataToken(customer));

            assert.notProperty(payload, 'fn');
            assert.notProperty(payload, 'ln');
            assert.equal(payload.nn, authHelper.DEFAULT_NICKNAME);
        });

        it('uses the default nickname from the turnTo resource bundle when it is overridden', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY }, { 'turnTo.sso.defaultNickname': '  Valued shopper  ' });
            var customer = createCustomer();
            customer.profile.firstName = '';
            customer.profile.lastName = '';

            var payload = decodePayload(authHelper.getUserDataToken(customer));

            assert.equal(payload.nn, 'Valued shopper');
        });

        it('falls back to the built-in default nickname when the resource override is shorter than 5 characters', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY }, { 'turnTo.sso.defaultNickname': 'Bob' });
            var customer = createCustomer();
            customer.profile.firstName = '';
            customer.profile.lastName = '';

            var payload = decodePayload(authHelper.getUserDataToken(customer));

            assert.equal(payload.nn, authHelper.DEFAULT_NICKNAME);
        });

        it('trims whitespace before checking nickname length and before sending names', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var paddedShortName = createCustomer();
            paddedShortName.profile.firstName = '  Ann  ';
            paddedShortName.profile.lastName = '';
            var paddedFullName = createCustomer();
            paddedFullName.profile.firstName = ' Jane ';
            paddedFullName.profile.lastName = 'Doe  ';

            var shortPayload = decodePayload(authHelper.getUserDataToken(paddedShortName));
            var fullPayload = decodePayload(authHelper.getUserDataToken(paddedFullName));

            assert.equal(shortPayload.nn, authHelper.DEFAULT_NICKNAME);
            assert.equal(fullPayload.fn, 'Jane');
            assert.equal(fullPayload.ln, 'Doe');
        });

        it('uses the default nickname when first and last name are empty', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var customer = createCustomer();
            customer.profile.firstName = '   ';
            customer.profile.lastName = null;

            var payload = decodePayload(authHelper.getUserDataToken(customer));

            assert.notProperty(payload, 'fn');
            assert.notProperty(payload, 'ln');
            assert.equal(payload.nn, authHelper.DEFAULT_NICKNAME);
        });

        it('signs the token with the site auth key using HS256', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });

            var parts = authHelper.getUserDataToken(createCustomer()).split('.');
            var expectedSignature = crypto.createHmac('sha256', AUTH_KEY)
                .update(parts[0] + '.' + parts[1])
                .digest('base64')
                .replace(/\+/g, '-')
                .replace(/\//g, '_')
                .replace(/=/g, '');

            assert.equal(parts[2], expectedSignature);
        });

        it('returns null when the locale has no auth key', function () {
            var authHelper = loadAuthHelper({ turntoSiteKey: 'site-key' });

            assert.isNull(authHelper.getUserDataToken(createCustomer()));
        });

        it('returns null for a guest customer', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var guest = createCustomer();
            guest.authenticated = false;
            guest.registered = false;

            assert.isNull(authHelper.getUserDataToken(guest));
        });

        it('returns null when customer is null or missing profile/customerNo', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var noProfile = { authenticated: true, registered: true, profile: null };
            var noCustomerNo = createCustomer();
            noCustomerNo.profile.customerNo = '';

            assert.isNull(authHelper.getUserDataToken(null));
            assert.isNull(authHelper.getUserDataToken(noProfile));
            assert.isNull(authHelper.getUserDataToken(noCustomerNo));
        });

        it('returns null when localized preferences are null or auth key is empty', function () {
            assert.isNull(loadAuthHelper(null).getUserDataToken(createCustomer()));
            assert.isNull(loadAuthHelper({ turntoAuthKey: '' }).getUserDataToken(createCustomer()));
        });
    });

    describe('getLoggedInDataToken', function () {
        it('identifies the user by their customer number', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });

            var payload = decodePayload(authHelper.getLoggedInDataToken(createCustomer()));

            assert.equal(payload.ua, '00012345');
        });

        it('uses the same ua as the user data token', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var customer = createCustomer();
            customer.profile.customerNo = '00067890';

            var userData = decodePayload(authHelper.getUserDataToken(customer));
            var loggedInData = decodePayload(authHelper.getLoggedInDataToken(customer));

            assert.equal(loggedInData.ua, '00067890');
            assert.equal(loggedInData.ua, userData.ua);
        });

        it('returns null when the locale has no auth key', function () {
            var authHelper = loadAuthHelper({ turntoSiteKey: 'site-key' });

            assert.isNull(authHelper.getLoggedInDataToken(createCustomer()));
        });

        it('returns null for a guest customer', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var guest = createCustomer();
            guest.authenticated = false;
            guest.registered = false;

            assert.isNull(authHelper.getLoggedInDataToken(guest));
        });

        it('returns null when customer is null or missing profile/customerNo', function () {
            var authHelper = loadAuthHelper({ turntoAuthKey: AUTH_KEY });
            var noProfile = { authenticated: true, registered: true, profile: null };
            var noCustomerNo = createCustomer();
            noCustomerNo.profile.customerNo = null;

            assert.isNull(authHelper.getLoggedInDataToken(null));
            assert.isNull(authHelper.getLoggedInDataToken(noProfile));
            assert.isNull(authHelper.getLoggedInDataToken(noCustomerNo));
        });
    });
});
