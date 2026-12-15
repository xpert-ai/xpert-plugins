import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleIcon,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  File,
  Frame,
  Grid2X2,
  Hand,
  History,
  Layers3,
  LockKeyhole,
  Minus,
  MousePointer2,
  MoveHorizontal,
  MoveVertical,
  PenTool,
  Plus,
  RectangleHorizontal,
  RefreshCw,
  Save,
  Share2,
  Slash,
  Sparkles,
  StretchHorizontal,
  Trash2,
  Type,
  Upload,
  WrapText,
  type RoundedIcon
} from '@xpert-ai/plugin-shadcn-vue'
import { defineComponent, h, type PropType } from 'vue'
import type { Tool } from '@open\u002dpencil/vue'

export type PencilIconName =
  | 'archive'
  | 'assets'
  | 'check'
  | 'book'
  | 'chevronDown'
  | 'chevronLeft'
  | 'chevronRight'
  | 'code'
  | 'columns'
  | 'copy'
  | 'cursor'
  | 'download'
  | 'eye'
  | 'file'
  | 'frame'
  | 'grid'
  | 'hand'
  | 'history'
  | 'horizontal'
  | 'layers'
  | 'line'
  | 'lock'
  | 'minus'
  | 'pen'
  | 'plus'
  | 'rectangle'
  | 'refresh'
  | 'save'
  | 'share'
  | 'sparkles'
  | 'text'
  | 'trash'
  | 'upload'
  | 'vertical'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'alignTop'
  | 'alignMiddle'
  | 'alignBottom'
  | 'alignStretch'
  | 'wrap'

const icons = new Map<string, RoundedIcon>([
  ['archive', Archive],
  ['assets', Grid2X2],
  ['book', BookOpen],
  ['check', Check],
  ['chevronDown', ChevronDown],
  ['chevronLeft', ChevronLeft],
  ['chevronRight', ChevronRight],
  ['code', Code2],
  ['columns', Columns2],
  ['copy', Copy],
  ['cursor', MousePointer2],
  ['download', Download],
  ['eye', Eye],
  ['file', File],
  ['frame', Frame],
  ['grid', Grid2X2],
  ['hand', Hand],
  ['history', History],
  ['horizontal', MoveHorizontal],
  ['layers', Layers3],
  ['line', Slash],
  ['lock', LockKeyhole],
  ['minus', Minus],
  ['pen', PenTool],
  ['plus', Plus],
  ['rectangle', RectangleHorizontal],
  ['refresh', RefreshCw],
  ['save', Save],
  ['share', Share2],
  ['sparkles', Sparkles],
  ['text', Type],
  ['trash', Trash2],
  ['upload', Upload],
  ['vertical', MoveVertical],
  ['alignLeft', AlignStartVertical],
  ['alignCenter', AlignCenterVertical],
  ['alignRight', AlignEndVertical],
  ['alignTop', AlignStartHorizontal],
  ['alignMiddle', AlignCenterHorizontal],
  ['alignBottom', AlignEndHorizontal],
  ['alignStretch', StretchHorizontal],
  ['wrap', WrapText]
])

export function renderIcon(name: PencilIconName | string, className = 'pencil-icon') {
  return h(icons.get(name) ?? CircleIcon, { size: 16, class: className, 'aria-hidden': true })
}

/** Bridges the compact dynamic icon map into SFC templates without duplicating SVG markup. */
export const PencilIcon = defineComponent({
  name: 'PencilIcon',
  props: {
    name: { type: String as PropType<PencilIconName>, required: true },
    className: { type: String, default: 'pencil-icon' }
  },
  setup(props) {
    return () => renderIcon(props.name, props.className)
  }
})

export function toolIcon(tool: Tool | string): PencilIconName {
  const icons: Record<string, PencilIconName> = {
    SELECT: 'cursor',
    FRAME: 'frame',
    SECTION: 'columns',
    RECTANGLE: 'rectangle',
    ELLIPSE: 'rectangle',
    LINE: 'line',
    POLYGON: 'pen',
    STAR: 'sparkles',
    TEXT: 'text',
    PEN: 'pen',
    HAND: 'hand'
  }
  return icons[String(tool)] ?? 'cursor'
}

export function layerIcon(type: string): PencilIconName {
  const normalized = type.toUpperCase()
  if (normalized === 'CANVAS') return 'file'
  if (normalized === 'FRAME' || normalized === 'SECTION' || normalized === 'GROUP') return 'frame'
  if (normalized === 'TEXT') return 'text'
  if (normalized.includes('VECTOR') || normalized === 'LINE') return 'pen'
  if (normalized === 'COMPONENT' || normalized === 'INSTANCE') return 'assets'
  if (normalized === 'RECTANGLE' || normalized === 'ELLIPSE' || normalized === 'POLYGON' || normalized === 'STAR')
    return 'rectangle'
  return 'layers'
}
