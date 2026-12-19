// Execute candidate JavaScript only inside QuickJS/Wasm. No host bindings.
import { readFileSync } from "node:fs";
import { getQuickJS, shouldInterruptAfterDeadline } from "quickjs-emscripten";

const { source, fnName, cases } = JSON.parse(readFileSync(0, "utf8"));
const js = await getQuickJS();
const vm = js.newContext();
vm.runtime.setMemoryLimit(16 * 1024 * 1024);
vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 500));
try {
  const run = (script) => {
    const result = vm.unwrapResult(vm.evalCode(script));
    return result.consume((handle) => vm.dump(handle));
  };
  run('"use strict";\n' + source + '\n;void 0');
  for (const { args, expected } of cases) {
    const actual = run(`(() => { const a = ${JSON.stringify(args)}; return [${fnName}(...a), a]; })()`);
    if (JSON.stringify(actual) !== JSON.stringify([expected, args])) {
      process.exitCode = 1;
      break;
    }
  }
} finally {
  vm.dispose();
}
