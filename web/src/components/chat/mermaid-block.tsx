import { memo, useEffect, useId, useRef, useState } from "react"

let mermaidReady = false

export const ChatMermaidBlock = memo(function ChatMermaidBlock({
  code,
}: {
  code: string
}) {
  const id = useId().replace(/:/g, "")
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const node = host.current
    if (!node) return
    let cancelled = false
    setError(null)
    void import("mermaid").then(({ default: mermaid }) => {
      if (cancelled) return
      if (!mermaidReady) {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: document.documentElement.dataset.theme === "dark" ? "dark" : "default",
        })
        mermaidReady = true
      }
      return mermaid.render(`chat-mermaid-${id}`, code)
    }).then((result) => {
      if (cancelled || !result) return
      node.innerHTML = result.svg
    }).catch((cause: unknown) => {
      if (cancelled) return
      node.innerHTML = ""
      setError(cause instanceof Error ? cause.message : String(cause))
    })
    return () => {
      cancelled = true
      node.innerHTML = ""
    }
  }, [code, id])

  return (
    <div className="chat-mermaid">
      <div ref={host} className="chat-mermaid-diagram" />
      {error && (
        <div className="chat-mermaid-fallback">
          <p className="chat-mermaid-error" role="alert">
            Couldn’t render diagram: {error}
          </p>
          <pre>
            <code>{code}</code>
          </pre>
        </div>
      )}
    </div>
  )
})