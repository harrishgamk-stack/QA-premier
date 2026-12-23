import { readFile, writeFile, mkdir } from "node:fs/promises";
await mkdir("supabase/functions/_shared", { recursive: true });
for (const file of ["model", "engine", "fg-model", "fg-domain", "fg-result-routing", "access-domain", "coa-domain", "rm-domain", "rm-coa-domain", "module-access", "record-deletion", "rm-form-layout"]) {
  const source = await readFile(`src/lib/${file}.ts`, "utf8");
  await writeFile(
    `supabase/functions/_shared/${file}.ts`,
    source.replace(/from (["'])\.\/(model|fg-model|fg-domain|fg-result-routing|module-access)\1/g, 'from "./$2.ts"'),
  );
}
console.log("Shared domain engine prepared for Supabase Edge deployment.");
