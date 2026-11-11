'use strict';
// Fill the available display. Keep a readable minimum layout and scale uniformly.
(() => {
  const MIN_WIDTH=1024,MIN_HEIGHT=600;
  const frame=document.getElementById('display-frame');
  const screen=document.getElementById('screen');
  function fit() {
    const width=Math.max(1,document.documentElement.clientWidth);
    const height=Math.max(1,innerHeight);
    const scale=Math.min(1,width/MIN_WIDTH,height/MIN_HEIGHT);
    frame.style.width=`${width}px`;
    frame.style.height=`${height}px`;
    screen.style.width=`${width/scale}px`;
    screen.style.height=`${height/scale}px`;
    screen.style.transform=`scale(${scale})`;
  }
  window.addEventListener('resize',fit);
  fit();
})();
