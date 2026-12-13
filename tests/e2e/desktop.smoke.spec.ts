/** Requires an expressly authorized run with an actual Electron build,
 * independent Supabase test tenant and Wi-Fi capable host; never substitutes fixtures
 * for successful observations or anomaly scores.
 */
import { test, expect } from '@playwright/test';
import { _electron as electron } from 'playwright';
import path from 'node:path';

const required=['ETD_E2E_EMAIL','ETD_E2E_PASSWORD','ETD_SUPABASE_URL','ETD_SUPABASE_PUBLISHABLE_KEY'];
for(const name of required) if(!process.env[name])
  throw new Error(`E2E_DEPENDENCY_REQUIRED:${name}`);

// Electron invokes Python locally. Run only on Windows/Linux with a real Wi-Fi adapter.
test('authenticated desktop shows real diagnostic state and can navigate',async()=>{
  const project=path.resolve(__dirname,'..','..');
  const desktop=path.join(project,'apps','desktop');
  const app=await electron.launch({args:[path.join(desktop,'dist-electron','main.js')],cwd:desktop,
    env:{...process.env,ETD_APP_ENV:'production'}});
  try{
    const window=await app.firstWindow();
    await expect(window.getByRole('heading',{name:'Evil Twin Detector',exact:true})).toBeVisible();
    await window.getByLabel('E-mail').fill(process.env.ETD_E2E_EMAIL!);
    await window.getByLabel('Senha').fill(process.env.ETD_E2E_PASSWORD!);
    await window.getByRole('button',{name:/Entrar$/}).click();
    await expect(window.getByRole('navigation',{name:'Menu principal'})).toBeVisible();
    await window.getByRole('button',{name:'Diagnósticos'}).click();
    await expect(window.getByRole('heading',{name:'Diagnósticos'})).toBeVisible();
  } finally {await app.close();}
});
