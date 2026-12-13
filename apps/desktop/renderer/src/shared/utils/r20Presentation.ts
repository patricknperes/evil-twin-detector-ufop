import type { R15Verdict } from './r15Decision';

/** Presentation only. The underlying state, kind, guidance and evidence are not changed. */
export type R20Presentation = {title:string; tone:'info'|'warning'|'neutral'; explanation:string};
export function presentR20(v:R15Verdict):R20Presentation {
  switch(v.state){
    case 'COMPATIBLE': return {title:'Possível rede legítima',tone:'info',explanation:'Os identificadores e a proteção anunciada correspondem à referência cadastrada. A identidade não foi autenticada.'};
    case 'INVESTIGATE': return v.kind==='IDENTITY_AND_CONFIGURATION'
      ? {title:'Possível Evil Twin',tone:'warning',explanation:'O identificador diverge da referência e há diferenças de configuração ou histórico. Isso sugere investigar possível imitação, não confirma ataque.'}
      : {title:'Divergências — investigar',tone:'warning',explanation:'Há diferenças que precisam ser conferidas com o responsável pela rede. Podem ter causa legítima.'};
    case 'ATTENTION': return {title:'Indícios de risco',tone:'warning',explanation:'Foram observados fatores de risco ou anomalias. Eles não identificam, por si só, um Evil Twin.'};
    case 'UNVERIFIED': return {title:'Rede não verificada',tone:'neutral',explanation:'Não há referência suficiente para verificar a identidade da rede.'};
    case 'INCONCLUSIVE': return {title:'Análise inconclusiva',tone:'neutral',explanation:'Faltam dados comparáveis ou a qualidade é insuficiente. Não interprete como ausência de risco.'};
  }
}
export function presentRadio(v:R15Verdict):string {
  switch(v.radioState){
    case 'ORIGINAL_ALERT': return 'Indício estatístico pelo SVM';
    case 'ATTENTION_BAND': return 'Escore na faixa experimental de atenção';
    case 'BELOW_THRESHOLDS': return 'Sem indício nos limiares avaliados';
    case 'NOT_CALIBRATED': return 'Sem indício no limiar original; faixa adicional não calibrada';
    case 'UNAVAILABLE': return 'Sem resultado estatístico verificável';
  }
}
