// React's JSX runtime, with every text passed through the chosen language first (index.js).
import * as react from 'react/jsx-runtime'
import { translated } from './index.js'

export const Fragment = react.Fragment
export const jsx = (type, props, key) => react.jsx(type, translated(props), key)
export const jsxs = (type, props, key) => react.jsxs(type, translated(props), key)
