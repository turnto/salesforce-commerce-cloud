'use strict';

var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();
var sinon = require('sinon');

var PDP_URL = 'https://www.example.com/en-us/shoe/123.html';

describe('int_turnto_sitegenesis_v5/cartridge/controllers/SpeedFlex', function () {
    var controller;
    var customerMgrMock;
    var authHelperMock;
    var turnToKeys;
    var renderedJSON;

    function setCustomer(isRegistered) {
        global.session.getCustomer = function () {
            return { authenticated: isRegistered, registered: isRegistered, profile: {} };
        };
    }

    function loadController() {
        controller = proxyquire('../../../../cartridges/int_turnto_sitegenesis_v5/cartridge/controllers/SpeedFlex', {
            'dw/web/URLUtils': {
                url: function (action) {
                    return action;
                },
                https: function (action) {
                    return action;
                },
                home: function () {
                    return 'Home-Show';
                }
            },
            'dw/customer/CustomerMgr': customerMgrMock,
            'dw/system/Logger': { error: function () {}, warn: function () {} },
            '*/cartridge/scripts/guard': {
                ensure: function (filters, action) {
                    return { filters: filters, action: action };
                }
            },
            '*/cartridge/scripts/util/Response': {
                renderJSON: function (data) {
                    renderedJSON = data;
                }
            },
            '*/cartridge/scripts/util/AuthHelper': authHelperMock,
            '*/cartridge/scripts/util/TurnToHelperUtil': {
                getLocalizedSitePreferenceFromRequestLocale: function () {
                    return turnToKeys;
                },
                validateRedirectUrl: function (url) {
                    return url;
                }
            }
        });
    }

    beforeEach(function () {
        customerMgrMock = { logoutCustomer: sinon.spy() };
        authHelperMock = {
            getUserDataToken: sinon.stub().returns('user-data-token'),
            getLoggedInDataToken: sinon.stub().returns('logged-in-token')
        };
        turnToKeys = { turntoAuthKey: 'auth-key' };
        renderedJSON = null;
        global.session = { custom: {} };
        global.request = {
            getHttpReferer: function () {
                return PDP_URL;
            }
        };
        global.response = { redirect: sinon.spy() };
        loadController();
    });

    afterEach(function () {
        delete global.session;
        delete global.request;
        delete global.response;
        delete global.customer;
    });

    describe('UserData', function () {
        it('returns the user data token for a logged-in customer', function () {
            setCustomer(true);

            controller.UserData.action();

            assert.deepEqual(renderedJSON, { isUserLoggedIn: true, userDataToken: 'user-data-token' });
        });

        it('returns an error when the locale has no auth key', function () {
            setCustomer(true);
            turnToKeys = { turntoSiteKey: 'site-key' };

            controller.UserData.action();

            assert.isTrue(renderedJSON.error);
            assert.isFalse(renderedJSON.isUserLoggedIn);
        });

        it('returns an error when a logged-in user token cannot be generated', function () {
            setCustomer(true);
            authHelperMock.getUserDataToken.returns(null);

            controller.UserData.action();

            assert.isTrue(renderedJSON.error);
            assert.isFalse(renderedJSON.isUserLoggedIn);
        });

        it('sends a guest to the SpeedFlex login redirect', function () {
            setCustomer(false);

            controller.UserData.action();

            assert.deepEqual(renderedJSON, { isUserLoggedIn: false, redirectUrl: 'SpeedFlex-LoginRedirect' });
        });
    });

    describe('LoginRedirect', function () {
        it('remembers the PDP and sends a guest to login', function () {
            global.customer = { authenticated: false };

            controller.LoginRedirect.action();

            assert.equal(global.session.custom.TargetLocation, PDP_URL);
            assert.isTrue(global.response.redirect.calledWith('Login-Show'));
        });

        it('returns a logged-in customer to the remembered PDP and forgets it', function () {
            global.customer = { authenticated: true };
            global.session.custom.TargetLocation = PDP_URL;

            controller.LoginRedirect.action();

            assert.isTrue(global.response.redirect.calledWith(PDP_URL));
            assert.notProperty(global.session.custom, 'TargetLocation');
        });
    });

    describe('LoggedInData', function () {
        it('returns the logged-in data token for the current customer', function () {
            setCustomer(true);

            controller.LoggedInData.action();

            assert.deepEqual(renderedJSON, { userDataToken: 'logged-in-token' });
        });

        it('returns null token without error for a guest customer', function () {
            setCustomer(false);
            authHelperMock.getLoggedInDataToken.returns(null);

            controller.LoggedInData.action();

            assert.deepEqual(renderedJSON, { userDataToken: null });
        });

        it('returns an error when a logged-in customer token cannot be generated', function () {
            setCustomer(true);
            authHelperMock.getLoggedInDataToken.returns(null);

            controller.LoggedInData.action();

            assert.isTrue(renderedJSON.error);
            assert.isNull(renderedJSON.userDataToken);
        });
    });

    describe('LoggedOut', function () {
        it('is an HTTPS POST endpoint that logs the customer out', function () {
            assert.sameMembers(controller.LoggedOut.filters, ['https', 'post']);

            controller.LoggedOut.action();

            assert.isTrue(customerMgrMock.logoutCustomer.calledOnce);
            assert.deepEqual(renderedJSON, { isUserLoggedIn: false });
        });
    });
});
