/** How a status is coloured. `info`: under way. `done`: finished for good. */
export type CardTone = 'good' | 'warning' | 'bad' | 'info' | 'done' | 'neutral'

/** One Echo does not know is left out. */
export type CardIcon =
  | 'alert'
  | 'branch'
  | 'bug'
  | 'build'
  | 'calendar'
  | 'chart'
  | 'check'
  | 'clock'
  | 'comment'
  | 'commit'
  | 'company'
  | 'deploy'
  | 'document'
  | 'draft'
  | 'issue'
  | 'merge'
  | 'money'
  | 'person'
  | 'priority'
  | 'project'
  | 'pull-request'
  | 'release'
  | 'repository'
  | 'search'
  | 'security'
  | 'server'
  | 'tag'
  | 'team'

/**
 * A card as it is sent. Only `text` reads Echo's marks (`*bold*`, `_italic_`, `[words](https://…)`);
 * everything else is shown as it is written. Every address is `https`.
 */
export interface Card {
  /** Beside the title. Without one, the status chooses. */
  icon?: CardIcon
  /** What it is about, shown before the title: a repository, a project. */
  source?: { name: string; url?: string }
  title?: string
  /** Where the title leads. */
  url?: string
  text?: string
  status?: { label: string; tone?: CardTone }
  /** At most 10. An `icon` is shown in place of the name. */
  fields?: { name: string; value: string; url?: string; icon?: CardIcon }[]
  /** Buttons that open a link. At most 5. */
  actions?: { label: string; url: string }[]
  /**
   * It needs somebody: everyone in the channel finds it on their Home, under "Waiting for someone", until you
   * post the same `key` without this. So the post needs a `key`. It notifies nobody by itself.
   */
  waiting?: boolean
}

/** Builds a `Card`, one part at a time. Give it to `post` as it is. */
export class CardBuilder {
  readonly #card: Card

  constructor(title: string) {
    this.#card = { title }
  }

  icon(name: CardIcon): this {
    this.#card.icon = name
    return this
  }

  /** What it is about, shown before the title: a repository, a project. */
  source(name: string, url?: string | undefined): this {
    this.#card.source = { name, ...(url && { url }) }
    return this
  }

  /** Where the title leads. */
  link(url: string): this {
    this.#card.url = url
    return this
  }

  /** Words with Echo's marks. Put anybody else's words through `escape()`. */
  text(marks: string): this {
    this.#card.text = marks
    return this
  }

  status(label: string, tone?: CardTone): this {
    this.#card.status = tone ? { label, tone } : { label }
    return this
  }

  field(
    name: string,
    value: string,
    { url, icon }: { url?: string | undefined; icon?: CardIcon | undefined } = {}
  ): this {
    this.#card.fields = [
      ...(this.#card.fields ?? []),
      { name, value, ...(url && { url }), ...(icon && { icon }) },
    ]
    return this
  }

  /** A button that opens a link. */
  open(label: string, url: string): this {
    this.#card.actions = [...(this.#card.actions ?? []), { label, url }]
    return this
  }

  /**
   * It needs somebody: on the Home of everyone in the channel until you post the same `key` without this.
   * The post needs a `key`.
   */
  waiting(on = true): this {
    this.#card.waiting = on
    return this
  }

  /** The plain object. `JSON.stringify` calls this. */
  toJSON(): Card {
    return { ...this.#card }
  }
}

export const card = (title: string): CardBuilder => new CardBuilder(title)
