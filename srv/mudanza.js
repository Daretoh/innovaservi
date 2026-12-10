/* Aviso para quien llega desde innovaservi.com (?desde=com) */
(function(){
const u=new URL(location.href);if(u.searchParams.get('desde')!=='com')return;
u.searchParams.delete('desde');history.replaceState(null,'',u.pathname+u.search+u.hash);
const s=document.createElement('style');s.textContent=`
.mud{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:rgba(12,15,46,.55);backdrop-filter:blur(6px);animation:mudF .4s ease both}
.mud-c{position:relative;max-width:440px;width:100%;background:#fff;border-radius:26px;padding:34px 30px 28px;text-align:center;box-shadow:0 40px 90px -30px rgba(0,0,0,.6);animation:mudS .6s cubic-bezier(.2,.8,.2,1) both}
.mud-d{display:flex;align-items:center;justify-content:center;gap:12px;margin:0 0 20px;font:800 19px/1 'Plus Jakarta Sans',sans-serif;color:#1b1f5e}
.mud-d s{color:#9aa0c3;text-decoration-thickness:2px}
.mud-d i{display:block;width:34px;height:2px;background:#ff6b00;position:relative;animation:mudA 1.2s .4s ease both}
.mud-d i:after{content:'';position:absolute;right:-1px;top:-4px;border:5px solid transparent;border-left-color:#ff6b00;border-right:0}
.mud-d b{color:#ff6b00}
.mud-c h2{margin:0 0 10px;font:800 26px/1.15 'Plus Jakarta Sans',sans-serif;letter-spacing:-.02em;color:#141849}
.mud-c p{margin:0 0 22px;color:#555b80;font-size:16px;line-height:1.5}
.mud-c button{border:0;background:#ff6b00;color:#fff;font:700 16px 'Inter',sans-serif;padding:14px 26px;border-radius:999px;cursor:pointer;width:100%}
.mud-c button:hover{background:#e85f00}
.mud.fuera{animation:mudF .3s ease reverse both}
@keyframes mudF{from{opacity:0}}@keyframes mudS{from{opacity:0;transform:translateY(24px) scale(.96)}}@keyframes mudA{from{width:0}}
@media (prefers-reduced-motion:reduce){.mud,.mud-c,.mud-d i{animation:none}}`;
document.head.appendChild(s);
const m=document.createElement('div');m.className='mud';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','mud-t');
m.innerHTML='<div class="mud-c"><div class="mud-d"><s>innovaservi.com</s><i></i><b>innovaservi.cl</b></div><h2 id="mud-t">Nos cambiamos de casa</h2><p>Misma empresa, mismo equipo y sitio nuevo. Desde ahora estamos en <b>innovaservi.cl</b>: guárdelo para la próxima.</p><button type="button">Ver el sitio nuevo</button></div>';
const cerrar=()=>{m.classList.add('fuera');setTimeout(()=>m.remove(),300);document.removeEventListener('keydown',esc)};
const esc=e=>{if(e.key==='Escape')cerrar()};
m.addEventListener('click',e=>{if(e.target===m||e.target.tagName==='BUTTON')cerrar()});document.addEventListener('keydown',esc);
document.body.appendChild(m);m.querySelector('button').focus({preventScroll:true});
})();
