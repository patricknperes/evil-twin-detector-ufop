import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ExperimentalHistory } from '../modules/model/ExperimentalHistory';

afterEach(cleanup);
it('keeps history read-only for ordinary users, without calling model controls', async()=>{
  const history=vi.fn().mockResolvedValue({total:0,items:[]});
  const exportHistory=vi.fn(), load=vi.fn();
  Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{history,exportHistory,load}}});
  render(<ExperimentalHistory view="alerts" refreshSeconds={120}/>);
  await screen.findByText('Observações com algum indício: 0');
  expect(history).toHaveBeenCalledWith({limit:10,offset:0,alerts_only:true});
  expect(screen.queryByRole('button',{name:/Exportar página experimental/})).toBeNull();
  expect(exportHistory).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});
