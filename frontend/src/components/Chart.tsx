import { BarChart, LineChart } from 'echarts/charts'
import {
  AriaComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  TooltipComponent,
} from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import ReactEChartsCore from 'echarts-for-react/lib/core'
import type { EChartsReactProps } from 'echarts-for-react/lib/types'
import { forwardRef } from 'react'

echarts.use([
  AriaComponent,
  BarChart,
  CanvasRenderer,
  GridComponent,
  LegendComponent,
  LineChart,
  MarkAreaComponent,
  TooltipComponent,
])

export const ReactECharts = forwardRef<ReactEChartsCore, EChartsReactProps>(
  function ReactECharts(props, ref) {
    return <ReactEChartsCore ref={ref} echarts={echarts} {...props} />
  },
)
