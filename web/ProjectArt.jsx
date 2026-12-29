import React, { useId } from 'react'
import './project-art.css'

// The same project keeps its landscape when the list is searched or reordered.
const palettes = [
  ['#bec2fb', '#ffdfd8', '#fff7db', '#ab9de8', '#776cca', '#454583'],
  ['#9fcff5', '#ffe4cc', '#fff7ce', '#82b4df', '#4d85b9', '#2d568a'],
  ['#8accd0', '#f8ecc9', '#fffcdf', '#78b8ae', '#468f95', '#255772'],
  ['#f5bbb1', '#ffebbe', '#fffce6', '#e29b86', '#b4686f', '#714d73'],
  ['#5960bb', '#eda7c4', '#fff2d7', '#8972b9', '#5853a1', '#302d71'],
  ['#b3d7cb', '#fff4c9', '#fffcef', '#87b8a1', '#548e7f', '#286168'],
  ['#7291db', '#ffced4', '#fff9eb', '#9397da', '#5a6cb0', '#333e82'],
  ['#f3a497', '#ffdb9a', '#fff8cd', '#e18d64', '#ac6154', '#654056'],
]
export function ProjectArt({ projectNo }) {
  const id = useId().replace(/:/g, '')
  let seed = 17
  for (const char of projectNo || '') seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0
  const [sky, light, sun, far, mid, near] = palettes[seed % palettes.length]
  function random(limit) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * limit)
  }
  const x = 135 + random(156)
  const y = 33 + random(12)
  const ridge = (top, range) => {
    let path = 'M-10 ' + top
    for (let i = 0; i < 8; i++) {
      const a = i * 54
      path += ' Q' + (a + 14) + ' ' + (top + random(range)) + ' ' + (a + 44) + ' ' + (top + random(range))
    }
    return path + ' V116 H-10 Z'
  }
  return (
    <svg
      className="pa-landscape"
      viewBox="0 0 408 112"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id + 'sky'} x2="0" y2="1">
          <stop stopColor={sky} />
          <stop offset=".68" stopColor={light} />
        </linearGradient>
        <linearGradient id={id + 'water'} x2="0" y2="1">
          <stop stopColor={light} />
          <stop offset="1" stopColor={sky} />
        </linearGradient>
      </defs>
      <rect width="408" height="112" fill={'url(#' + id + 'sky)'} />
      <circle cx={x} cy={y} r="30" fill={sun} opacity=".18" />
      <circle cx={x} cy={y} r="20" fill={sun} />
      <g fill="white" opacity=".56">
        <path d="M44 35q16-1 23-4t16-1q4-6 15-4t12 5q15 1 21 4Z" />
        <path d="M293 21q7-3 15-2 7-8 18-4 3-2 12 2l22 4Z" />
      </g>
      <path d={ridge(38, 34)} fill={far} />
      <path d={ridge(53, 25)} fill={mid} />
      <rect y="75" width="408" height="37" fill={'url(#' + id + 'water)'} />
      <g stroke={sun} strokeLinecap="round" opacity=".8">
        {Array.from({ length: 12 }, (_, i) => {
          const start = x - 18 + random(22)
          return <path key={i} d={`M${start} ${77 + i * 2.7}h${6 + random(25)}`} />
        })}
      </g>
      <g transform={random(2) ? 'translate(408 0) scale(-1 1)' : undefined}>
        <path d="M0 44Q36 48 63 67T161 85H0ZM408 52Q362 61 345 75T282 91H408Z" fill={mid} />
        <path d="M0 64Q55 78 81 91T213 112H0ZM408 74Q389 75 358 92T250 112H408Z" fill={near} />
        <g fill={near}>
          {Array.from({ length: 20 }, (_, i) => {
            const dx = 326 + i * 4
            const dy = 78 + (408 - dx) * 0.39
            const h = 9 + random(20)
            return <path key={i} d={`M${dx} ${dy}l4 -${h} 4 ${h}Z`} />
          })}
        </g>
        <path
          d="M116 21q4-1 7 3 1-3 6-4M132 14q3 0 5 3 1-3 5-4"
          stroke={near}
          fill="none"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}
