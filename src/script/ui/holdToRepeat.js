// Code Made By Laturb7z | Vitor Almeida

// Repete uma ação enquanto o botão estiver pressionado
export function enableHoldToRepeat(button, action) {
  const HOLD_DELAY = 320;
  const REPEAT_INTERVAL = 130;
  
  let holdTimer = null;
  let repeatTimer = null;
  let holding = false;
  let repeating = false;
  let pointerId = null;
  let suppressNextClick = false;
  
  // Interrompe a repetição e limpa os temporizadores
  function stopHolding() {
    clearTimeout(holdTimer);
    clearInterval(repeatTimer);
    
    holdTimer = null;
    repeatTimer = null;
    holding = false;
    pointerId = null;
  }
  
  button.addEventListener('pointerdown', event => {
    if (button.disabled || !event.isPrimary || event.button !== 0) return;
    
    suppressNextClick = false;
    
    stopHolding();
    
    holding = true;
    repeating = false;
    pointerId = event.pointerId;
    
    if (button.setPointerCapture) {
      button.setPointerCapture(event.pointerId);
    }
    
    holdTimer = setTimeout(() => {
      if (!holding) return;
      
      repeating = true;
      
      if (!button.disabled) {
        action();
      }
      
      repeatTimer = setInterval(() => {
        if (button.disabled) {
          stopHolding();
          return;
        }
        
        action();
      }, REPEAT_INTERVAL);
      
    }, HOLD_DELAY);
  });
  
  button.addEventListener('pointerup', event => {
    if (pointerId !== event.pointerId) return;
    
    suppressNextClick = repeating;
    stopHolding();
  });
  
  button.addEventListener('pointercancel', stopHolding);
  button.addEventListener('lostpointercapture', stopHolding);
  
  button.addEventListener('click', event => {
    if (suppressNextClick) {
      suppressNextClick = false;
      event.preventDefault();
      return;
    }
    if (!button.disabled) action();
  });
  
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
  });
}
