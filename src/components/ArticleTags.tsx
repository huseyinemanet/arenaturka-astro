import { topicLabel } from "../lib/topic-label.mjs"
import { renderToStaticMarkup } from "react-dom/server"
import { Badge } from "./ui/badge"

interface ArticleTag { id: number; name: string; normalized: string }

export default function ArticleTags({ tags }: { tags: ArticleTag[] }) {
  if (!tags.length) return null
  return (
    <nav className="native-tags" aria-label="Haber etiketleri">
      {tags.map((tag) => (
        <Badge key={tag.id} variant="secondary" render={<a href={"/konu-etiketleri/" + encodeURIComponent(tag.normalized)} />}>
          #{topicLabel(tag.name)}
        </Badge>
      ))}
    </nav>
  )
}

export function renderArticleTags(tags: ArticleTag[]) {
  return renderToStaticMarkup(<ArticleTags tags={tags} />)
}
