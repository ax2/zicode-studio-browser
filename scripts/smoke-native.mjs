import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const directory = mkdtempSync(join(tmpdir(), "studio-browser-"));
process.env.STUDIO_BROWSER_DEV_DIR = directory;
async function session(check) {
  const server = await createServer({ mode: "native", optimizeDeps: { noDiscovery: true, include: [] }, server: { hmr: false } });
  try {
    // Reserve a loopback socket without competing with interactive dev sessions.
    const listening = once(server.httpServer, "listening");
    server.httpServer.listen(0, "127.0.0.1");
    await listening;
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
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
const template = "https://search.example/results?group=guide&q={query}";
try {
  await session(async call => {
    assert.equal(await call(save,"https://example.invalid"),403);
    assert.equal((await call({kind:"state",path:"unrelated"})).error,"invalid_request");
    assert.equal((await call({kind:"state"})).data.searchEngine,"bing");
    assert.equal((await call({kind:"setSearchEngine",engine:"duckDuckGo"})).data,"duckDuckGo");
    assert.ok((await call({kind:"setSearchEngine",engine:"unknown"})).error);
    assert.equal((await call({kind:"setCustomSearchTemplate",template})).data,template);
    assert.ok((await call({kind:"setCustomSearchTemplate",template:"bad"})).error);
    assert.equal((await call({kind:"setVerticalTabs",vertical:true})).data,true);
    assert.equal((await call({kind:"setStartupMode",mode:"workspace"})).data,"workspace");
    assert.equal((await call({kind:"setStartupMode",mode:"invalid"})).error,"invalid_preference");
    assert.equal((await call({kind:"setVerticalTabs",vertical:"false"})).error,"invalid_request");
    assert.equal((await call(save)).data.revision,1);
    assert.equal((await call(save)).error,"stale_session");
    assert.equal((await call(bookmark)).data.revision,1);
    assert.ok((await call(bookmark)).error);
    assert.ok((await call({kind:"visit",title:"private",url:"https://user@studio.example/"})).error);
    assert.ok((await call({kind:"visit",title:tab.title,url:tab.url})).data);
  });
  await session(async call => {
    const state = (await call({kind:"state"})).data;
    assert.deepEqual(state.session.tabs,[tab]);
    assert.equal(state.searchEngine,"duckDuckGo");
    assert.equal(state.customSearchTemplate,template);
    assert.equal(state.verticalTabs,true);
    assert.equal(state.startupMode,"workspace");
    assert.equal((await call({kind:"setStartupMode",mode:"browser"})).data,"browser");
    assert.equal((await call({kind:"setVerticalTabs",vertical:false})).data,false);
    assert.equal((await call({kind:"removeCustomSearchTemplate"})).data,null);
    assert.equal((await call({kind:"bookmarks",request:{kind:"list"}})).data.bookmarks[0].url,tab.url);
    const page=(await call(history)).data;
    assert.equal(page.entries.length,1);
    assert.equal(page.entries[0].title,tab.title);
    await call({kind:"history",request:{kind:"clear",throughId:page.latestId}});
    assert.equal((await call(history)).data.entries.length,0);
    const record = async title => (await call({ kind: "visit", url: tab.url, title })).data;
    const first = await record("调试一");
    await record("调试二");
    const third = await record("调试三");
    const remove = ids => call({ kind: "history", request: { kind: "removeSelected", ids } });
    assert.equal((await remove([first, page.latestId])).error, "Selected visits changed. Cancel and refresh history.");
    assert.equal((await call(history)).data.entries.length, 3);
    const remaining = (await remove([third, first])).data.entries;
    assert.deepEqual(remaining.map(visit => visit.title), ["调试二"]);
    const second = { ...tab, id: "422fbdad-1242-45a1-96ff-5c0a41e699a0", url: "https://studio.example/second" };
    const both = { ...save, expectedRevision: 1, tabs: [tab, second] };
    assert.equal((await call({ ...both, tabs: [tab, tab] })).error, "invalid_tab");
    assert.equal((await call(both)).data.revision, 2);
    assert.equal((await call({ ...both, expectedRevision: 2 })).data.revision, 2);
    assert.equal((await call(both)).error, "stale_session");
    const close = { kind: "save", expectedRevision: 2, tabs: [], activeTab: null };
    const closed = (await call(close)).data;
    assert.deepEqual(closed.closedTabs, [{ tab, index: 0 }, { tab: second, index: 1 }]);
    assert.equal((await call(both)).error, "stale_session");
  });
  await session(async call => {
    const { session } = (await call({ kind: "state" })).data;
    assert.deepEqual((await call(history)).data.entries.map(visit => visit.title), ["调试二"]);
    assert.equal((await call({kind:"bookmarks",request:{kind:"list"}})).data.bookmarks[0].url,tab.url);
    assert.equal(session.closedTabs.length, 2);
    const [older, latest] = session.closedTabs;
    const unchanged = await call({ kind: "save", expectedRevision: session.revision, tabs: [], activeTab: null });
    assert.deepEqual(unchanged.data, session);
    assert.equal(older.tab.url, tab.url);
    assert.equal(latest.tab.url, "https://studio.example/second");
    const after = (await call({kind:"state"})).data;
    assert.equal(after.customSearchTemplate,null);
    assert.equal(after.verticalTabs,false);
    assert.equal(after.startupMode,"browser");
    assert.equal(after.searchEngine,"duckDuckGo");
    const restored = (await call({ ...save, expectedRevision: session.revision })).data;
    assert.deepEqual(restored.tabs, [tab]);
    assert.deepEqual(restored.closedTabs, [latest]);
    assert.equal((await call({ ...save, expectedRevision: session.revision })).error, "stale_session");
    assert.deepEqual((await call({ kind: "state" })).data.session, restored);

    const batch = Array.from({ length: 52 }, (_, i) => ({
      ...tab, id: "422fbdad-1242-45a1-96ff-" + String(i).padStart(12, "0"),
    }));
    const opened = (await call({ ...save, tabs: batch, activeTab: batch[0].id, expectedRevision: restored.revision })).data;
    const closed = (await call({ kind: "save", expectedRevision: opened.revision, tabs: [], activeTab: null })).data;
    assert.deepEqual(closed.closedTabs, batch.slice(2).map((tab, i) => ({ tab, index: i + 2 })));
  });
  console.log("Verified selective closed-tab recovery, startup and search settings and tab layout across restarts, bookmark and history persistence, stale writes and origin isolation.");
} finally {
  rmSync(directory,{recursive:true,force:true});
}
