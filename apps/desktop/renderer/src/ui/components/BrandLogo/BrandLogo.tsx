import { useAppearance } from '../../../app/AppProviders';
import horizontalBlack from '../../assets/brand/horizontal-black.svg';
import horizontalWhite from '../../assets/brand/horizontal-white.svg';
import symbolBlack from '../../assets/brand/symbol-black.svg';
import symbolWhite from '../../assets/brand/symbol-white.svg';
import institutionalBlack from '../../assets/brand/institutional-black.svg';
import institutionalWhite from '../../assets/brand/institutional-white.svg';
const variants = { horizontal: { light: horizontalBlack, dark: horizontalWhite }, symbol: { light: symbolBlack, dark: symbolWhite }, institutional: { light: institutionalBlack, dark: institutionalWhite } } as const;
export function BrandLogo({ variant = 'horizontal', mode, decorative = false, className }: {
  variant?: keyof typeof variants; mode?: 'light' | 'dark'; decorative?: boolean; className?: string;
}) {
  const appearance = useAppearance();
  return <img className={className} src={variants[variant][mode ?? appearance.mode]} alt={decorative ? '' : 'Evil Twin Detector'} draggable={false} style={{ display: 'block', maxWidth: '100%', height: 'auto' }} />;
}
