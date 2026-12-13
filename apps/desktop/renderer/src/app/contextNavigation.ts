import type { Route } from './routes';
export type NavigationFrame={key:number;route:Route;networkId:string|null;scanId:string|null;detailLabel?:string;scroll?:number};
export type NavigationState={frame:NavigationFrame;trail:NavigationFrame[];serial:number};
export const initialNavigation:NavigationState={frame:{key:0,route:'dashboard',networkId:null,scanId:null},trail:[],serial:0};
export function visit(state:NavigationState,route:Route):NavigationState {
  return {serial:state.serial+1,trail:[],frame:{key:state.serial+1,route,networkId:null,scanId:null}};
}
export function openContext(state:NavigationState,route:'networks'|'scan',id:string,origin:{detailLabel?:string;scroll:number}):NavigationState {
  const frame={key:state.serial+1,route,networkId:route==='networks'?id:null,scanId:route==='scan'?id:null};
  return {serial:state.serial+1,trail:[...state.trail,{...state.frame,...origin}].slice(-32),frame};
}
export function returnContext(state:NavigationState,index=state.trail.length-1):NavigationState {
  if(index<0||index>=state.trail.length)return state;
  return {...state,frame:state.trail[index],trail:state.trail.slice(0,index)};
}
export function validContext(state:NavigationState,allowed:readonly Route[]):NavigationState {
  if(!allowed.includes(state.frame.route))return visit(state,'dashboard');
  if(state.trail.some(frame=>!allowed.includes(frame.route)))return {...state,trail:[]};
  return state;
}
