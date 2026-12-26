import { referrers } from "./config";

/**
 * The script customers put on their site. It does nothing unless the visit came from an AI assistant or the page has our question on it.
 * Without consent it stores nothing in the browser: the reference lives only in the page. With consent it is kept in localStorage so it survives to checkout.
 */
export const siteScript = (origin: string, options: string[]): string => {
  const sources = Object.keys(referrers.utmSources),
    hosts = Object.keys(referrers.hosts);
  return `(function(){
var s=document.currentScript,k=s&&s.getAttribute("data-key");if(!k||window.alugence)return;
var api=${JSON.stringify(`${origin}/api/collect`)},hosts=${JSON.stringify(hosts)},utm=${JSON.stringify(sources)},NAME="alugence_ref",ref=null;
var days=Math.min(180,parseInt(s.getAttribute("data-days")||"30",10)||30),ok=s.getAttribute("data-consent")==="granted";
function send(b){b.k=k;var j=JSON.stringify(b);try{if(navigator.sendBeacon&&navigator.sendBeacon(api,new Blob([j],{type:"text/plain"})))return}catch(e){}
fetch(api,{method:"POST",body:j,headers:{"content-type":"text/plain"},keepalive:true,credentials:"omit"}).catch(function(){})}
function host(u){try{return new URL(u).hostname.toLowerCase()}catch(e){return""}}
function id(){var a=new Uint8Array(18);crypto.getRandomValues(a);return btoa(String.fromCharCode.apply(null,a)).replace(/\\+/g,"-").replace(/\\//g,"_")}
function load(){try{var v=JSON.parse(localStorage.getItem(NAME)||"null");if(v&&v.x>Date.now())return v.r;localStorage.removeItem(NAME)}catch(e){}return null}
function keep(){if(ok&&ref)try{localStorage.setItem(NAME,JSON.stringify({r:ref,x:Date.now()+days*864e5}))}catch(e){}}
function fill(root){if(!ref)return;(root||document).querySelectorAll('input[name="'+NAME+'"],input[name="attributes['+NAME+']"],input[data-alugence-ref]').forEach(function(i){i.value=ref});
(root||document).querySelectorAll("form[data-alugence]").forEach(function(f){if(!f.querySelector('input[name="'+NAME+'"]')){var i=document.createElement("input");i.type="hidden";i.name=NAME;i.value=ref;f.appendChild(i)}})}
var q=new URLSearchParams(location.search),src=(q.get("utm_source")||"").toLowerCase(),from=host(document.referrer);
var isAi=utm.indexOf(src)>-1||hosts.indexOf(from)>-1;
if(isAi){ref=id();send({t:"touch",ref:ref,page:location.origin+location.pathname+(src?"?utm_source="+encodeURIComponent(src)+(q.get("utm_medium")?"&utm_medium="+encodeURIComponent(q.get("utm_medium")):""):""),from:from?"https://"+from+"/":"",consent:ok});keep()}
else if(ok)ref=load();
var options=${JSON.stringify(options)};
function ask(el){if(el.getAttribute("data-ready"))return;el.setAttribute("data-ready","1");
var f=document.createElement("form"),l=document.createElement("label"),d=document.createElement("select"),o=document.createElement("input"),b=document.createElement("button"),n="alg"+id().slice(0,6);
l.htmlFor=n;l.textContent=el.getAttribute("data-question")||"How did you hear about us?";d.id=n;d.name="alugence_heard";d.required=true;
d.appendChild(new Option("Choose one",""));options.forEach(function(t){d.appendChild(new Option(t,t))});
o.type="text";o.maxLength=200;o.hidden=true;o.setAttribute("aria-label","Tell us where");d.onchange=function(){o.hidden=d.value!=="Somewhere else"};
b.type="submit";b.textContent=el.getAttribute("data-button")||"Send";[l,d,o,b].forEach(function(x){f.appendChild(x)});
f.onsubmit=function(e){e.preventDefault();send({t:"heard",answer:(!o.hidden&&o.value.trim())||d.value,record:el.getAttribute("data-record")||null,kind:el.getAttribute("data-kind")||"unknown"});var p=document.createElement("p");p.setAttribute("role","status");p.textContent=el.getAttribute("data-thanks")||"Thank you.";el.replaceChildren(p)};
el.appendChild(f)}
function run(){fill();document.querySelectorAll("[data-alugence-question]").forEach(ask)}
if(s.getAttribute("data-agents")==="on"){var moved=0,down=0,signs={};
var told=false,tell=function(){var l=Object.keys(signs);if(told||!(signs.webdriver||l.length>1))return;told=true;send({t:"agent",page:location.origin+location.pathname,signs:l})};
if(navigator.webdriver===true){signs.webdriver=1;tell()}
addEventListener("mousemove",function(){moved++},{passive:true});addEventListener("mousedown",function(e){down=e.timeStamp},{passive:true,capture:true});
addEventListener("click",function(e){if(!e.isTrusted||!e.detail||e.pointerType!=="mouse")return;var b=e.target&&e.target.getBoundingClientRect&&e.target.getBoundingClientRect();
if(moved<2)signs.no_movement=1;if(b&&b.width>20&&Math.abs(e.clientX-b.left-b.width/2)<1&&Math.abs(e.clientY-b.top-b.height/2)<1)signs.dead_centre=1;if(down&&e.timeStamp-down<8)signs.instant_click=1;tell()},{passive:true,capture:true});
addEventListener("input",function(e){if(e.inputType==="insertText"&&e.data&&e.data.length>8){signs.instant_typing=1;tell()}},{passive:true,capture:true})}
window.alugence={ref:function(){return ref},consent:function(v){ok=v!==false;if(ok){if(!ref)ref=load();keep();fill()}else{try{localStorage.removeItem(NAME)}catch(e){}}},heard:function(a,r,t){send({t:"heard",answer:a,record:r||null,kind:t||"unknown"})},refresh:run};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
})();`;
};
