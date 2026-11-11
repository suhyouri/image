'use strict';
window.mayflyHome = (() => {
  const screen=document.getElementById('home-screen');
  const siteTitle=document.getElementById('site-title');
  const homeText=[
    [document.getElementById('home-title-pixels'),'이 미지 This Midge'],
    ...Array.from(screen.querySelectorAll('[data-home-text]'), canvas=>[canvas,canvas.dataset.homeText]),
  ];
  let waiting=true;
  let cancelTyping;
  function notify(){window.dispatchEvent(new Event('mayfly-home-state'));}
  function goHome() {
    waiting=true;
    window.mayflyMinigame.cancel();
    window.mayflyWorld.reset();
    window.mayflyLife.reset();
    cancelTyping?.();
    cancelTyping=window.mayflyBitmapText.type(homeText);
    screen.hidden=false;document.body.classList.add('home-waiting');
    notify();document.getElementById('viewport').focus({preventScroll:true});
  }
  document.getElementById('home-button').addEventListener('click',goHome);
  return {
    get waiting(){return waiting;},
    goHome,
    start() {
      if(!waiting||!document.getElementById('opening').hidden||window.mayflyAdmin?.paused)return;
      cancelTyping?.();
      cancelTyping=window.mayflyBitmapText.type([[siteTitle.querySelector('canvas'),siteTitle.getAttribute('aria-label')]]);
      waiting=false;screen.hidden=true;document.body.classList.remove('home-waiting');
      notify();document.getElementById('viewport').focus({preventScroll:true});
    },
  };
})();
