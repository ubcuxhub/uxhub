// loader/loader.html from the original repo (inlined into its root layout at build time), with its
// asset paths made absolute: relative ones would resolve against /events/.
export const LOADER_HTML = `<div id="loader" role="status" aria-label="Loading">
  <div class="focus" id="lFocus"></div>
  <div class="bg" id="lBg"></div>
  <div class="center"><img class="glow" id="lGlow" src="/events/uxathon-2027/loader/final.webp" alt=""></div>
  <div class="center">
    <div class="xwrap" id="lXwrap">
      <div class="xbox" id="lBox">
        <div class="xin" id="lShots">
          <div class="mist" id="lMist">
            <div class="m xmask">
              <div class="grad"></div>
              <div class="fog" style="top:8%;height:38%;opacity:.95;--from:-18%;--to:14%;animation-duration:7s"></div>
              <div class="fog" style="top:40%;height:34%;opacity:.8;--from:16%;--to:-14%;animation-duration:9s"></div>
              <div class="fog" style="top:66%;height:40%;opacity:.9;--from:-10%;--to:18%;animation-duration:8s"></div>
              <div class="grain"></div>
              <div class="shine"></div>
            </div>
            <svg class="outline" viewBox="0 0 375 372" preserveAspectRatio="none" aria-hidden="true"><path d="M123.659 0H4.93344C4.93344 0 -6.1668 82.6547 4.93344 121.277C19.3814 171.547 123.659 187.885 123.659 187.885L4.93344 255.122V372H123.659L184.592 255.122L251.808 372H373.046V255.122L251.808 187.885C251.808 187.885 367.433 175.019 373.046 121.277C377.443 79.1757 373.046 0 373.046 0H251.808C251.808 0 232.5 121.277 184.592 121.277C136.685 121.277 123.659 0 123.659 0Z" fill="none" stroke="rgba(120,140,120,0.25)" stroke-width="1"/></svg>
          </div>
        </div>
        <div class="labels" id="lLabels">
          <svg class="tick" style="left:-22px;top:-22px" viewBox="0 0 11 11"><path d="M5.5 0V11M0 5.5H11" stroke="currentColor"/></svg>
          <svg class="tick" style="right:-22px;top:-22px" viewBox="0 0 11 11"><path d="M5.5 0V11M0 5.5H11" stroke="currentColor"/></svg>
          <svg class="tick" style="left:-22px;bottom:-22px" viewBox="0 0 11 11"><path d="M5.5 0V11M0 5.5H11" stroke="currentColor"/></svg>
          <svg class="tick" style="right:-22px;bottom:-22px" viewBox="0 0 11 11"><path d="M5.5 0V11M0 5.5H11" stroke="currentColor"/></svg>
          <div style="position:absolute;left:0;top:-28px"><span class="swap" id="lTL"><span>Trailhead</span></span></div>
          <div style="position:absolute;right:0;top:-28px;display:flex;gap:8px"><span style="opacity:.55">Elev</span><span id="lElev">0 m</span></div>
          <div class="coords" style="position:absolute;left:0;bottom:-28px;opacity:.55">49.85°N 123.00°W</div>
          <div style="position:absolute;right:0;bottom:-28px;text-align:right"><span class="swap" id="lBR" data-align="right"><span>05:40 First light</span></span></div>
          <div class="dashes" id="lDash"><span></span><span></span><span></span><span></span></div>
        </div>
      </div>
    </div>
  </div>
</div>`;

/** Once a browser session (sessionStorage): later full loads drop the markup before it paints. */
export const LOADER_SEEN_KEY = "uxathon-2027:loader";

/**
 * Runs as the HTML is parsed, right after the loader's markup and before anything paints, from inside
 * the page's root (its parent). It paints the hero entrance's start state on the root (their layout
 * put `entering` on <html>; on the root it can't outlive the page), and removes the loader if this
 * session has already seen it. sessionStorage that throws counts as seen.
 */
export const PRE_PAINT_SCRIPT = `(function(){var s=document.currentScript,r=s&&s.parentElement;if(!r)return;if(!matchMedia("(prefers-reduced-motion: reduce)").matches)r.classList.add("entering");var k=${JSON.stringify(LOADER_SEEN_KEY)},seen=true;try{seen=!!sessionStorage.getItem(k);if(!seen)sessionStorage.setItem(k,"1")}catch(e){}if(seen){var l=document.getElementById("loader");if(l)l.remove()}})()`;
