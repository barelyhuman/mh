import { createContext, useContext } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

interface Root { children: { type: string; tagName?: string; properties?: Record<string, unknown> }[] }

/** Each block takes the direction of its own text. Code always reads left to right. */
function direction() {
  return (tree: Root): void => {
    for (const node of tree.children) if (node.type === 'element' && node.tagName !== 'pre') node.properties!['dir'] = 'auto'
  }
}

const InLink = createContext(false)

// The page may not load pictures from elsewhere, so one is offered as a link to it.
function Picture({ src, alt }: { src?: string; alt?: string }) {
  const linked = useContext(InLink)
  return src && !linked ? <a href={src}>{alt || src}</a> : <>{alt}</>
}

const components: Components = {
  a: ({ node: _, children, ...props }) => <a {...props}><InLink.Provider value>{children}</InLink.Provider></a>,
  img: ({ src, alt }) => <Picture src={typeof src === 'string' ? src : undefined} alt={alt} />,
}

export function Markdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[direction]} components={components}>{text}</ReactMarkdown>
}
