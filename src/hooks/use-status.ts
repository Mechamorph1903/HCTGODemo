import { Status } from '@/constants/theme';
import { useThemeContext } from '@/context/ThemeContext';

//sibling to useTheme, for the danger/warning/success/info surfaces that were previously
//hardcoded as light-mode pastels in every component that needed one
export function useStatus() {
  const { isDark } = useThemeContext();
  return Status[isDark ? 'dark' : 'light'];
}
