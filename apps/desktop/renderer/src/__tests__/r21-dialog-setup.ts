// jsdom lacks the browser top layer. Only tests use this shim.
export function installDialogTestShim(){
  const proto=HTMLDialogElement.prototype;
  if(typeof proto.showModal!=='function') Object.defineProperty(proto,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
  if(typeof proto.close!=='function') Object.defineProperty(proto,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
}
