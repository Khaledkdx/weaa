// Stage a self-contained Deno entry point using the same modules as the Node server.
const { build } = require('../frontend/node_modules/esbuild');
const path = require('node:path');
const fs = require('node:fs');
const destination = process.argv[2];
if (!destination) throw new Error('Pass an empty staging directory');
const root = path.resolve(destination, 'supabase');
fs.mkdirSync(root);
fs.writeFileSync(path.join(root, 'config.toml'), 'project_id = "weaa"\n');
build({
  entryPoints: [path.join(__dirname, 'edge.mjs')],
  outfile: path.join(root, 'functions/weaa-drive-sync/index.ts'),
  bundle: true, format: 'esm', platform: 'neutral', target: 'es2022',
  external: ['node:*', 'npm:*'],
  banner: { js: "import { Buffer as NodeBuffer } from 'node:buffer';" },
  define: { Buffer: 'NodeBuffer' },
  plugins: [{
    name: 'deno-imports',
    setup(ctx) {
      ctx.onResolve({filter: /^(exceljs|node:crypto)$/}, args =>
        args.kind === 'require-call' ? {path: args.path, namespace: 'shim'} : undefined);
      ctx.onLoad({filter: /.*/, namespace: 'shim'}, args => ({
        contents: args.path === 'exceljs'
          ? "import excel from 'npm:exceljs@4.4.0'; module.exports = excel;"
          : "import * as crypto from 'node:crypto'; module.exports = crypto;",
      }));
    },
  }],
}).catch(() => { process.exitCode = 1; });
