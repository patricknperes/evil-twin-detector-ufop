import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { cn } from '@/shared/utils/cn';
import { Separator } from '@/ui/primitives/separator';

afterEach(cleanup);

describe('ETD redesign foundation', () => {
  it('combines conditional classes and resolves utility conflicts', () => {
    expect(cn('p-2', false && 'hidden', ['p-4', 'flex'])).toBe('p-4 flex');
  });
  it('renders a decorative separator and forwards its ref', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Separator ref={ref} data-testid="divider" />);
    const element = screen.getByTestId('divider');
    expect(element).toBe(ref.current);
    expect(element.getAttribute('role')).toBe('none');
    expect(element.classList.contains('h-px')).toBe(true);
  });
  it('supports semantic vertical separators and class overrides', () => {
    render(<Separator orientation="vertical" decorative={false} className="w-2" />);
    const element = screen.getByRole('separator');
    expect(element.getAttribute('aria-orientation')).toBe('vertical');
    expect(element.classList.contains('w-2')).toBe(true);
    expect(element.classList.contains('w-px')).toBe(false);
  });
});
