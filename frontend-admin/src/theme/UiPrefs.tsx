import { ConfigProvider } from 'antd'
import viVNRaw from 'antd/locale/vi_VN'
import dayjs from 'dayjs'
import 'dayjs/locale/vi'
import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react'
import { readPref, writePref } from '../lib/permissions'

export type FontScale = 'sm' | 'md' | 'lg'
dayjs.locale('vi')

// Mọi bộ chọn ngày hiển thị dd/MM/yyyy (có giờ: dd/MM/yyyy HH:mm, tháng: MM/yyyy)
const viVN = ((viVNRaw as unknown as { default?: typeof viVNRaw }).default ?? viVNRaw) as typeof viVNRaw
const viLocale = {
  ...viVN,
  DatePicker: {
    ...viVN.DatePicker!,
    lang: {
      ...viVN.DatePicker!.lang,
      fieldDateFormat: 'DD/MM/YYYY',
      fieldDateTimeFormat: 'DD/MM/YYYY HH:mm',
      fieldMonthFormat: 'MM/YYYY',
      fieldQuarterFormat: '[Quý] Q/YYYY',
      fieldYearFormat: 'YYYY',
      fieldWeekFormat: 'wo [tuần] YYYY',
    },
  },
}

const FONT_PX: Record<FontScale, number> = { sm: 13, md: 14, lg: 16 }

interface UiPrefs {
  fontScale: FontScale
  setFontScale: (value: FontScale) => void
}

const UiPrefsContext = createContext<UiPrefs>({ fontScale: 'md', setFontScale: () => undefined })

export const useUiPrefs = () => useContext(UiPrefsContext)

function initialScale(): FontScale {
  const saved = readPref('glowup_font_scale')
  return saved === 'sm' || saved === 'lg' ? saved : 'md'
}

export function UiPrefsProvider({ children }: PropsWithChildren) {
  const [fontScale, setScale] = useState<FontScale>(initialScale)
  const base = FONT_PX[fontScale]

  useEffect(() => {
    document.documentElement.style.setProperty('--gu-fs', `${base}px`)
  }, [base])

  const value = useMemo<UiPrefs>(
    () => ({
      fontScale,
      setFontScale: (next) => {
        setScale(next)
        writePref('glowup_font_scale', next)
      },
    }),
    [fontScale],
  )

  return (
    <UiPrefsContext.Provider value={value}>
      <ConfigProvider
        locale={viLocale}
        theme={{
          token: {
            colorPrimary: '#BE123C',
            colorInfo: '#2563EB',
            colorSuccess: '#15803D',
            colorWarning: '#B45309',
            colorError: '#DC2626',
            colorText: '#1F2937',
            colorTextSecondary: '#5B6472',
            colorBorder: '#D9DDE4',
            colorBorderSecondary: '#E8EBF0',
            colorBgLayout: '#E7EAF0',
            colorBgContainer: '#FFFFFF',
            borderRadius: 10,
            controlHeight: 38,
            fontSize: base,
            fontSizeSM: Math.max(12, base - 1),
            fontSizeLG: base + 2,
            fontSizeHeading1: base + 16,
            fontSizeHeading2: base + 14,
            fontSizeHeading3: base + 8,
            fontSizeHeading4: base + 4,
            fontSizeHeading5: base + 1,
            fontFamily:
              'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          },
          components: {
            Button: { primaryShadow: 'none', borderRadius: 8, fontWeight: 600 },
            Card: { borderRadiusLG: 12, headerBg: '#F3F5F9', headerFontSize: base + 4, headerHeight: 50 },
            Collapse: { headerBg: '#F3F5F9' },
            Input: { activeBorderColor: '#BE123C', hoverBorderColor: '#9F1239' },
            Select: { activeBorderColor: '#BE123C', hoverBorderColor: '#9F1239' },
            Table: {
              headerBg: '#EDF0F5',
              headerColor: '#374151',
              rowHoverBg: '#FFF7F9',
              headerSplitColor: 'transparent',
            },
            Menu: {
              darkItemBg: '#111827',
              darkSubMenuItemBg: '#0B1220',
              darkItemSelectedBg: '#3A1A25',
              darkItemSelectedColor: '#FFFFFF',
              darkItemHoverBg: '#1F2937',
              darkItemColor: '#C9CFD8',
              darkGroupTitleColor: '#8B95A5',
            },
          },
        }}
      >
        {children}
      </ConfigProvider>
    </UiPrefsContext.Provider>
  )
}
