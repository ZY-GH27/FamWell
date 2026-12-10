import type { ThemeConfig } from 'antd'

export const designTokens = {
  colorPrimary: '#0f766e',
  colorPrimaryHover: '#0b5f59',
  colorInfo: '#526c7e',
  colorSuccess: '#237a57',
  colorWarning: '#855200',
  colorError: '#b42318',
  colorText: '#18302e',
  colorTextSecondary: '#526966',
  colorBorder: '#dce7e5',
  colorBgLayout: '#f4f7f7',
  colorBgContainer: '#fcfefd',
  colorTextLightSolid: '#f8fffe',
  borderRadius: 10,
  borderRadiusLG: 18,
  fontFamily:
    "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', sans-serif",
  fontSize: 16,
  controlHeight: 44,
  controlHeightLG: 48,
  spaceUnit: 4,
} as const

export const elderDesignTokens = {
  ...designTokens,
  fontSize: 18,
  controlHeight: 52,
  controlHeightLG: 56,
} as const

export function getAntdTheme(elderMode = false): ThemeConfig {
  return {
    token: elderMode ? elderDesignTokens : designTokens,
    components: {
      Button: {
        fontWeight: 600,
        primaryShadow: 'none',
      },
      Menu: {
        itemBorderRadius: designTokens.borderRadius,
      },
    },
  }
}

export const antdTheme = getAntdTheme()
