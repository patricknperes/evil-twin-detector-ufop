import { createContext, useContext, useState, type ReactNode } from 'react';

const Context=createContext<{enabled:boolean;setEnabled:(value:boolean)=>void}|null>(null);
export function CandidatePageSession({children}:{children:ReactNode}) {
  const [enabled,setEnabled]=useState(false);
  return <Context.Provider value={{enabled,setEnabled}}>{children}</Context.Provider>;
}
export const useCandidatePageSession=()=>useContext(Context);
