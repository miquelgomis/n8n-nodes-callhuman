import { cpSync } from "node:fs";
for (const dir of ["nodes/CallHuman", "credentials"]) {
  for (const f of ["callhuman.svg", "callhuman.dark.svg"]) cpSync(`${dir}/${f}`, `dist/${dir}/${f}`);
}
