/* 判斷下方的「和 Claude 討論」對話框。
   網頁是公開的靜態頁，放不了 API 金鑰，所以把問題和頁面當下的數據整理好，交給使用者自己的 Claude 開新對話。
   電腦用桌面版的官方連結 claude://claude.ai/new?q=（只填入、不送出）；手機沒有對應的連結，改成先複製、再開啟 Claude 貼上。 */
function askClaude({chips, extra}){
  const MAX = 24000;   // Windows 上連結編碼後超過約 26 KB 會被截斷
  const phone = matchMedia("(pointer:coarse) and (hover:none)").matches, el = document.createElement("section");
  el.className = "ask panel"; el.setAttribute("aria-label", "和 Claude 討論");
  el.innerHTML = `<div><h2>和 Claude 討論這個判斷</h2><p class="meta">寫下問題，會連同這頁現在的判斷和數據一起帶進你的 Claude。</p></div>
    <div class="chips">${chips.map(c => `<button type="button">${c}</button>`).join("")}</div>
    <textarea id="ask-q" rows="3" aria-label="你的問題" placeholder="例如：${chips[0]}"></textarea>
    <div class="ask-go">${phone ? "" : `<a class="go" id="ask-open" href="#">在 Claude 開始討論</a>`}<button type="button" id="ask-copy"${phone?' class="go"':""}>複製問題和數據</button>${phone ? `<a class="go2" href="https://claude.ai/new" target="_blank" rel="noopener">開啟 Claude</a>` : ""}</div>
    <p class="meta" id="ask-s" role="status">${phone ? "先按複製，再開啟 Claude 貼上送出。" : "會打開 Claude 桌面版並填好內容，你看過再按送出。"}</p>
    <textarea id="ask-full" rows="8" readonly hidden aria-label="要貼到 Claude 的內容"></textarea>`;
  document.querySelector(".verdict").after(el);
  const box = $("ask-q"), say = t => { $("ask-s").textContent = t; };

  const text = n => { const c = n.cloneNode(true); c.querySelectorAll("a,small,.meta,svg,.tip,details,select,.zone").forEach(x => x.remove()); c.querySelectorAll("td,dt,dd,b,span,div,p").forEach(x => x.append(" ")); return c.textContent.replace(/\s+/g," ").trim(); };
  const lines = () => [...document.querySelectorAll("#pts>div")].map(d => `${text(d.children[0])}：${text(d.children[1])}`).concat((extra?.(text)||[]).filter(Boolean));
  const build = () => {
    const q = box.value.trim() || chips[0], ls = lines();
    const make = k => `我在看自己的「${document.querySelector("h1").textContent}」頁面，想和你討論。\n\n我的問題：${q}\n\n頁面現在的判斷：${$("head").textContent}\n${text($("by"))}\n\n${ls.slice(0,k).join("\n")}${k<ls.length?"\n（後面的數據太長，已省略）":""}\n\n請用繁體中文先直接回答問題，再說明用了哪些數據。這頁的判斷是固定規則產生的，你不同意的地方請直接指出來。`;
    let k = ls.length; while (k > 0 && encodeURIComponent(make(k)).length > MAX) k--;
    return make(k);
  };
  const ready = () => { if ($("pts").children.length) return true; say("數據還沒讀進來，請稍等幾秒再試。"); return false; };
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch(e) { const f = $("ask-full"); f.value = t; f.hidden = false; f.focus(); f.select(); return false; } };

  el.querySelector(".chips").onclick = e => { if (e.target.tagName==="BUTTON"){ box.value = e.target.textContent; box.focus(); } };
  const open = $("ask-open");
  if (open) open.onclick = e => { if (!ready()) return e.preventDefault(); open.href = "claude://claude.ai/new?q="+encodeURIComponent(build());
    say("正在打開 Claude。沒有反應的話，請按「複製問題和數據」，再到 claude.ai 貼上。"); };
  $("ask-copy").onclick = async () => { if (!ready()) return;
    const ok = await copy(build());
    say(ok ? "已複製。到 Claude 的新對話貼上，就能開始討論。" : "瀏覽器不讓網頁複製，請手動複製下面的內容，貼到 Claude。"); };
}
