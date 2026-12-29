import * as react from 'react/jsx-dev-runtime'
import { translated } from './index.js'

export const Fragment = react.Fragment
export const jsxDEV = (type, props, ...rest) => react.jsxDEV(type, translated(props), ...rest)
