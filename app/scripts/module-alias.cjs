const Module = require('module');
const path = require('path');

const distModules = path.resolve(__dirname, '../dist/src/modules');
const originalResolve = Module._resolveFilename;

Module._resolveFilename = function resolveAlias(request, parent, isMain, options) {
  if (typeof request === 'string' && request.startsWith('@modules/')) {
    const name = request.slice('@modules/'.length);
    return originalResolve.call(
      this,
      path.join(distModules, name, 'index.js'),
      parent,
      isMain,
      options,
    );
  }
  return originalResolve.call(this, request, parent, isMain, options);
};
