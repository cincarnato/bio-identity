import {normalizePath, type Plugin} from 'vite'

// The Drax renderers paint canvas colors directly and do not expose theme props.
// Keep the adapter limited to their presentation; Drax still owns data and drawing.
const renderers = /\/node_modules\/@drax\/dashboard-vue\/src\/components\/GroupByCard\/renders\/GroupBy(Bars|Lines|Pie|Gallery)Render\.vue$/
const seriesTokens = ['primary', 'accent-foreground', 'info', 'retry', 'success', 'warning', 'error', 'pending']
const drawFunctions = {Bars: 'drawBarChart', Lines: 'drawLineChart', Pie: 'drawPieChart'} as const
const canvasTokens: Record<string, string> = {
  '#e0e0e0': 'muted',
  '#9ca3af': 'muted',
  '#f5f5f5': 'border',
  '#e5e7eb': 'border',
  '#ffffff': 'surface',
  '#666': 'muted',
  '#6b7280': 'muted',
  '#333': 'on-surface',
  '#374151': 'on-surface',
  '#4b5563': 'on-surface',
  '#111827': 'on-surface',
}

export default function draxDashboardTheme(): Plugin {
  return {
    name: 'bio-identity:drax-dashboard-theme',
    enforce: 'pre',
    transform(source, id) {
      const renderer = normalizePath(id).match(renderers)?.[1]
      if (!renderer) return

      const palette = /const colors = \[[\s\S]*?\]/
      if (!palette.test(source)) this.error(`Unable to theme the Drax ${renderer} palette`)

      const tokens = JSON.stringify(seriesTokens)
      const themed = source
        .replaceAll('grey-lighten-1', 'muted')
        .replace('rgba(0, 0, 0, 0.6)', 'rgb(var(--v-theme-muted))')
        .replace(/rgba\(0, 0, 0, 0\.0[24]\)/g, 'rgb(var(--v-theme-surface-variant))')

      if (renderer === 'Gallery') {
        return themed.replace(palette, `const colors = ${tokens}`)
          .replace(':color="card.color"\n              variant="tonal"', 'variant="outlined"')
          .replace(/color="black"(\s+)variant="tonal"/, 'color="surface-variant"$1variant="flat"')
          .replaceAll('color="black"', 'color="surface"')
      }

      const draw = drawFunctions[renderer as keyof typeof drawFunctions]
      if (!themed.includes(`const ${draw} =`) || !themed.includes('</script>')) {
        this.error(`Unable to observe theme changes in the Drax ${renderer} chart`)
      }

      let result = themed
        .replace('<script setup lang="ts">', '<script setup lang="ts">\nimport {useTheme} from "vuetify";')
        .replace(palette, `const seriesTokens = ${tokens}\nconst {current: chartTheme} = useTheme()
const chartColor = (name: string) => chartTheme.value.colors[name]
const colors = computed(() => seriesTokens.map(chartColor))`)
        .replace(/const fallbackColor = '[^']+'\n/, '')
        .replace('colors[index % colors.length] ?? fallbackColor', 'colors.value[index % colors.value.length]!')
        .replace(/(ctx\.(?:fillStyle|strokeStyle) = )'(#[\da-f]+)'/gi, (_, assignment, color: string) => {
          const token = canvasTokens[color.toLowerCase()]
          if (!token) this.error(`Unmapped Drax ${renderer} canvas color ${color}`)
          return `${assignment}chartColor('${token}')`
        })
        .replace(/(ctx\.font = '[^'\n]+)sans-serif/g, '$1Inter, Roboto, sans-serif')
        .replace('</script>', `watch(chartTheme, ${draw}, {flush: 'post'})\n</script>`)

      if (renderer === 'Pie') {
        result = result.replace(/const getContrastColor = \(hexColor: string\) => \{[\s\S]*?\n\}/,
          `const getContrastColor = (color: string) => {
  const token = seriesTokens.find(token => chartColor(token) === color)
  return chartColor(token ? 'on-' + token : 'on-surface')
}`)
      } else if (renderer === 'Lines') {
        result = result.replace('ctx.fillStyle = series.color', 'ctx.fillStyle = chartColor("on-surface")')
      }
      return result
    },
  }
}
