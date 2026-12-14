'use strict';

var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru().noPreserveCache();

describe('int_turnto_core_v5/cartridge/scripts/jobsteps/TurnToFeedUpload', function () {
    var filesByLocale;
    var failingBuildFiles;
    var failingUploadFiles;
    var uploadedFiles;
    var archivedFiles;
    var loggedErrors;

    function StatusMock(status, code, message) {
        this.status = status;
        this.code = code;
        this.message = message;
    }
    StatusMock.OK = 0;
    StatusMock.ERROR = 1;

    function createList(items) {
        var list = items.slice();
        list.size = function () { return list.length; };
        list.clone = function () { return createList(list); };
        list.remove = function (item) {
            var index = list.indexOf(item);
            if (index !== -1) {
                list.splice(index, 1);
            }
        };
        return list;
    }

    function FileMock(path) {
        this.fullPath = path;
        var parts = path.split('/');
        this.name = parts[parts.length - 1];
    }
    FileMock.IMPEX = 'IMPEX';
    FileMock.SEPARATOR = '/';
    FileMock.getRootDirectory = function () {
        return { getFullPath: function () { return '/impex'; } };
    };
    FileMock.prototype.exists = function () { return true; };
    FileMock.prototype.mkdirs = function () { return true; };
    FileMock.prototype.getFullPath = function () { return this.fullPath; };
    FileMock.prototype.getName = function () { return this.name; };
    FileMock.prototype.renameTo = function (target) {
        archivedFiles.push(target.fullPath);
        return true;
    };
    FileMock.prototype.listFiles = function () {
        var locale = this.name;
        if (!filesByLocale[locale]) {
            return null;
        }
        var dir = this.fullPath;
        return createList(filesByLocale[locale].map(function (fileName) {
            return new FileMock(dir + '/' + fileName);
        }));
    };

    function loadJobStep() {
        return proxyquire('../../../../../cartridges/int_turnto_core_v5/cartridge/scripts/jobsteps/TurnToFeedUpload', {
            'dw/io/File': FileMock,
            'dw/system/Logger': { error: function () {}, info: function () {} },
            'dw/system/Status': StatusMock,
            '*/cartridge/scripts/util/TurnToHelperUtil': {
                getAllowedLocales: function () { return Object.keys(filesByLocale); },
                getHashMapOfKeys: function () {
                    var entries = [{
                        key: JSON.stringify('siteKeyA'),
                        value: { locales: Object.keys(filesByLocale).join(','), authKey: 'authKeyA', domain: 'turnto.com' }
                    }];
                    entries.size = function () { return entries.length; };
                    return { entrySet: function () { return entries; } };
                },
                logJobError: function (context, error) {
                    var message = context + '. Error message: ' + error.message;
                    loggedErrors.push(message);
                    return ' ERROR: ' + message;
                }
            },
            '*/cartridge/scripts/service/FeedUploadService': {
                call: function (container) {
                    uploadedFiles.push(container.file.name);
                    var ok = failingUploadFiles.indexOf(container.file.name) === -1;
                    return {
                        isOk: function () { return ok; },
                        error: ok ? null : 500,
                        errorMessage: ok ? null : 'server error'
                    };
                }
            },
            '*/cartridge/scripts/util/ServiceFactory': {
                buildFeedUploadRequestContainer: function (postFileLocation, file) {
                    if (failingBuildFiles.indexOf(file.name) !== -1) {
                        throw new Error('cannot read file');
                    }
                    return { file: file };
                }
            }
        });
    }

    function run() {
        return loadJobStep().Run({
            ServiceID: 'turnto.http.upload',
            PostFileLocation: '/feedUpload',
            FilePattern: '^orders_.*\\.txt$',
            NoFileFoundStatus: 'OK'
        });
    }

    beforeEach(function () {
        filesByLocale = {};
        failingBuildFiles = [];
        failingUploadFiles = [];
        uploadedFiles = [];
        archivedFiles = [];
        loggedErrors = [];
        global.empty = function (val) {
            return val === null || val === undefined || val === '';
        };
    });

    afterEach(function () {
        delete global.empty;
    });

    it('uploads and archives all matching files and returns OK', function () {
        filesByLocale = { en_US: ['orders_a.txt', 'catalog.txt', 'orders_b.txt'] };

        var status = run();

        assert.equal(status.status, StatusMock.OK);
        assert.equal(status.message, 'Upload successful.');
        assert.deepEqual(uploadedFiles, ['orders_a.txt', 'orders_b.txt']);
        assert.lengthOf(archivedFiles, 2);
    });

    it('continues to the next file in the locale when one file throws', function () {
        filesByLocale = { en_US: ['orders_a.txt', 'orders_b.txt', 'orders_c.txt'] };
        failingBuildFiles = ['orders_b.txt'];

        var status = run();

        assert.equal(status.status, StatusMock.ERROR);
        assert.include(status.message, 'orders_b.txt');
        assert.deepEqual(uploadedFiles, ['orders_a.txt', 'orders_c.txt']);
        assert.lengthOf(archivedFiles, 2);
        assert.lengthOf(loggedErrors, 1);
    });

    it('does not archive a file whose upload fails and includes the file path in the status', function () {
        filesByLocale = { en_US: ['orders_a.txt', 'orders_b.txt'] };
        failingUploadFiles = ['orders_a.txt'];

        var status = run();

        assert.equal(status.status, StatusMock.ERROR);
        assert.include(status.message, '/impex/TurnTo/en_US/orders_a.txt');
        assert.deepEqual(archivedFiles, ['/impex/TurnTo/Archive/orders_b.txt']);
    });
});
