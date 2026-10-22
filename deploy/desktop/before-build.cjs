// esbuild bundles every desktop dependency except Electron and Node built-ins.
// This tells electron-builder that node_modules is handled here, so Linux runtime
// and development-tool dependencies are never collected into desktop packages.
module.exports = async function beforeBuild() { return false }
