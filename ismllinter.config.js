// Please check all available configurations and rules
// at https://www.npmjs.com/package/isml-linter.
//
// Formatting rules beyond SFRA's own baseline (indent, one-element-per-line,
// align-isset, max-depth) are intentionally off: templates that override SFRA
// must stay diffable against the SFRA source they were copied from.
// lowercase-filename is off because override filenames must match SFRA's
// camelCase names exactly. eslint-to-isscript is off because SiteGenesis
// <isscript> blocks use Rhino type annotations (var x : dw.util.List) that
// ESLint cannot parse.

const config = {
    rootDir: './cartridges',
    rules: {

        // Line by line rules;
        'enforce-require'     : {},
        'no-br'               : {},
        'no-git-conflict'     : {},
        'no-import-package'   : {},
        'no-inline-style'     : {},
        'no-space-only-lines' : {},
        'no-tabs'             : {},
        'no-trailing-spaces'  : {},

        // Tree rules;
        'leading-iscontent'    : {},
        'leading-iscache'      : {},
        'no-redundant-context' : {},
        'no-embedded-isml'     : {},
        'no-hardcode'          : {},
        'no-require-in-loop'   : {},
        'no-deprecated-attrs'  : {},
        'contextual-attrs'     : {},
        'custom-tags'          : {},
        'no-iselse-slash'      : {},
        'empty-eof'            : {},
        'disallow-tags'        : {
            values : ['style', 'iframe']
        },
        'enforce-security'     : {},
        'strict-void-elements' : {}
    }
};

module.exports = config;
