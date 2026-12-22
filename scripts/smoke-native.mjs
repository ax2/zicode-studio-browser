import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const directory = mkdtempSync(join(tmpdir(), "studio-browser-"));
process.env.STUDIO_BROWSER_DEV_DIR = directory;
async function session(check) {
  const server = await createServer({ mode: "native", optimizeDeps: { noDiscovery: true, include: [] }, server: { port: 0 } });
  try {
    await server.listen();
    const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
    await check(async (request, from = origin) => {
      const response = await fetch(origin + "/__studio/browser", {
        method: "POST", headers: { origin: from, "content-type": "application/json" },
        body: JSON.stringify(request), signal: AbortSignal.timeout(8000),
      });
      if (from !== origin) return response.status;
      assert.equal(response.status, 200);
      return response.json();
    });
  } finally { await server.close(); }
}
const tab = { id:"c65c5747-0038-4526-99f4-04de5a082af6", url:"https://studio.example/", title:"调试页" };
const save = {kind:"save", expectedRevision:0, tabs:[tab], activeTab:tab.id};
const bookmark = {kind:"bookmarks", request:{kind:"save",expectedRevision:0,folders:[],bookmarks:[{...tab,folderId:null}]}};
const history = {kind:"history", request:{kind:"list",query:"调试"}};
try {
  await session(async call => {
    assert.equal(await call(save,"https://example.invalid"),403);
    assert.equal((await call({kind:"state",path:"unrelated"})).error,"invalid_request");
    assert.equal((await call(save)).data.revision,1);
    assert.equal((await call(save)).error,"stale_session");
    assert.equal((await call(bookmark)).data.revision,1);
    assert.ok((await call(bookmark)).error);
    assert.ok((await call({kind:"visit",title:"private",url:"https://user@studio.example/"})).error);
    assert.ok((await call({kind:"visit",title:tab.title,url:tab.url})).data);
  });
  await session(async call => {
    assert.deepEqual((await call({kind:"state"})).data.session.tabs,[tab]);
    assert.equal((await call({kind:"bookmarks",request:{kind:"list"}})).data.bookmarks[0].url,tab.url);
    const page=(await call(history)).data;
    assert.equal(page.entries.length,1);
    assert.equal(page.entries[0].title,tab.title);
    await call({kind:"history",request:{kind:"clear",throughId:page.latestId}});
    assert.equal((await call(history)).data.entries.length,0);
  });
  console.log("Verified session, bookmark and history persistence, stale writes and origin isolation.");
} finally {
  rmSync(directory,{recursive:true,force:true});
}
