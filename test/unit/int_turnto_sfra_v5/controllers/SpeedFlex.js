'use strict';

var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();
var sinon = require('sinon');

var PDP_URL = 'https://www.example.com/en-us/shoe/123.html';

describe('int_turnto_sfra_v5/cartridge/controllers/SpeedFlex', function () {
    var routes;
    var httpsMiddleware;
    var authHelperMock;
    var customerMgrMock;
    var privacyCache;
    var validRedirectUrl;

    function loadController(endpoints) {
        routes = {};
        httpsMiddleware = function () {};
        var serverMock = {
            middleware: { https: httpsMiddleware },
            get: function (name) {
                var args = Array.prototype.slice.call(arguments, 1);
                routes[name] = {
                    method: 'GET',
                    middlewares: args.slice(0, -1),
                    handler: args[args.length - 1]
                };
            },
            post: function (name) {
                var args = Array.prototype.slice.call(arguments, 1);
                routes[name] = {
                    method: 'POST',
                    middlewares: args.slice(0, -1),
                    handler: args[args.length - 1]
                };
            },
            exports: function () {
                return routes;
            }
        };

        proxyquire('../../../../cartridges/int_turnto_sfra_v5/cartridge/controllers/SpeedFlex', {
            server: serverMock,
            'dw/web/URLUtils': {
                url: function () {
                    return Array.prototype.join.call(arguments, '/');
                }
            },
            'dw/system/Logger': { error: function () {} },
            'dw/customer/CustomerMgr': customerMgrMock,
            '*/cartridge/scripts/util/AuthHelper': authHelperMock,
            '*/cartridge/config/oAuthRenentryRedirectEndpoints': endpoints || {
                1: 'Account-Show',
                3: 'SpeedFlex-LoginRedirect'
            },
            '*/cartridge/scripts/util/TurnToHelperUtil': {
                validateRedirectUrl: function () {
                    return validRedirectUrl;
                }
            }
        });
    }

    function callRoute(name) {
        var res = {
            json: function (data) {
                this.viewData = data;
            },
            redirect: function (url) {
                this.redirectUrl = url;
            }
        };
        var req = { session: { privacyCache: privacyCache } };
        routes[name].handler(req, res, function () {});
        return res;
    }

    function setCustomer(isRegistered) {
        global.session.getCustomer = function () {
            return { authenticated: isRegistered, registered: isRegistered, profile: {} };
        };
    }

    beforeEach(function () {
        authHelperMock = {
            getUserDataToken: sinon.stub().returns('user-data-token'),
            getLoggedInDataToken: sinon.stub().returns('logged-in-token')
        };
        customerMgrMock = { logoutCustomer: sinon.spy() };
        privacyCache = {
            store: {},
            get: function (key) {
                return this.store[key];
            },
            set: function (key, value) {
                this.store[key] = value;
            }
        };
        validRedirectUrl = PDP_URL;
        global.session = {};
        global.request = {
            getHttpReferer: function () {
                return PDP_URL;
            }
        };
        loadController();
    });

    afterEach(function () {
        delete global.session;
        delete global.request;
    });

    describe('UserData', function () {
        it('returns the user data token for a logged-in customer', function () {
            setCustomer(true);

            var res = callRoute('UserData');

            assert.deepEqual(res.viewData, { isUserLoggedIn: true, userDataToken: 'user-data-token' });
        });

        it('sends a guest to login with the SpeedFlex return endpoint and remembers the PDP', function () {
            setCustomer(false);

            var res = callRoute('UserData');

            assert.deepEqual(res.viewData, { isUserLoggedIn: false, redirectUrl: 'Login-Show/rurl/3' });
            assert.equal(privacyCache.get('speedFlexRedirectUrl'), PDP_URL);
        });

        it('returns an error for a guest when the referring page fails redirect validation', function () {
            validRedirectUrl = null;
            setCustomer(false);

            var res = callRoute('UserData');

            assert.isTrue(res.viewData.error);
            assert.isFalse(res.viewData.isUserLoggedIn);
            assert.isUndefined(privacyCache.get('speedFlexRedirectUrl'));
        });

        it('returns an error when SpeedFlex-LoginRedirect is missing from the login redirect endpoints', function () {
            loadController({ 1: 'Account-Show', 2: 'Checkout-Begin' });
            setCustomer(false);

            var res = callRoute('UserData');

            assert.isTrue(res.viewData.error);
            assert.isFalse(res.viewData.isUserLoggedIn);
        });

        it('returns an error when a logged-in user token cannot be generated', function () {
            setCustomer(true);
            authHelperMock.getUserDataToken.returns(null);

            var res = callRoute('UserData');

            assert.isTrue(res.viewData.error);
            assert.isFalse(res.viewData.isUserLoggedIn);
        });
    });

    describe('LoggedInData', function () {
        it('returns the logged-in data token for the current customer', function () {
            setCustomer(true);

            var res = callRoute('LoggedInData');

            assert.include(routes.LoggedInData.middlewares, httpsMiddleware);
            assert.deepEqual(res.viewData, { userDataToken: 'logged-in-token' });
        });

        it('returns null token without error for a guest customer', function () {
            setCustomer(false);
            authHelperMock.getLoggedInDataToken.returns(null);

            var res = callRoute('LoggedInData');

            assert.deepEqual(res.viewData, { userDataToken: null });
        });

        it('returns an error when a logged-in customer token cannot be generated', function () {
            setCustomer(true);
            authHelperMock.getLoggedInDataToken.returns(null);

            var res = callRoute('LoggedInData');

            assert.isTrue(res.viewData.error);
            assert.isNull(res.viewData.userDataToken);
        });
    });

    describe('LoggedOut', function () {
        it('is a POST endpoint that logs the customer out', function () {
            var res = callRoute('LoggedOut');

            assert.equal(routes.LoggedOut.method, 'POST');
            assert.include(routes.LoggedOut.middlewares, httpsMiddleware);
            assert.isTrue(customerMgrMock.logoutCustomer.calledOnce);
            assert.deepEqual(res.viewData, { isUserLoggedIn: false });
        });
    });

    describe('LoginRedirect', function () {
        it('returns the customer to the remembered PDP and forgets it', function () {
            privacyCache.set('speedFlexRedirectUrl', PDP_URL);

            var res = callRoute('LoginRedirect');

            assert.equal(res.redirectUrl, PDP_URL);
            assert.isNull(privacyCache.get('speedFlexRedirectUrl'));
        });

        it('falls back to the account page when no PDP was remembered', function () {
            var res = callRoute('LoginRedirect');

            assert.equal(res.redirectUrl, 'Account-Show');
        });
    });
});
