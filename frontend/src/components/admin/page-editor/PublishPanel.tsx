import { Form, useNavigation } from 'react-router'

/**
 * "Ready to publish": what `missing[]` says publishing still needs (each linked to its field when
 * `anchorOf` knows it), the Publish / Unpublish button and a link to the public page. The result
 * of either button is a toast; a refused publish is explained by this checklist.
 */
export function PublishPanel(props: {
  status: 'DRAFT' | 'PUBLISHED'
  missing: { field: string; message: string }[]
  /** Input id to link a missing field to, or undefined for no link. */
  anchorOf: (field: string) => string | undefined
  /** Shown when the country or state is not live, so a published page stays off the site. */
  notLiveNote?: string
  /** The public address of the page. */
  previewHref: string
  readOnly: boolean
}) {
  const { status, missing, anchorOf, notLiveNote, previewHref, readOnly } = props
  const busy = useNavigation().state !== 'idle'
  const published = status === 'PUBLISHED'
  return (
    <Form method="post" preventScrollReset>
      {missing.length === 0 ? (
        <p className="callout" role="status">
          Every required detail is filled in.{published ? '' : ' This page can be published.'}
        </p>
      ) : (
        <div className="callout">
          <h3>Still missing ({missing.length}) before it can be published</h3>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {missing.map((m) => {
              const anchor = anchorOf(m.field)
              return <li key={`${m.field}|${m.message}`}>{anchor ? <a href={`#${anchor}`}>{m.message}</a> : m.message}</li>
            })}
          </ul>
        </div>
      )}
      {notLiveNote && <p className="hint">{notLiveNote}</p>}
      <p>
        <a href={previewHref} target="_blank" rel="noopener noreferrer">
          Preview the public page
        </a>
        <span className="hint" style={{ display: 'block' }}>
          Opens {previewHref} in a new tab. Visitors (and this preview) see it only once it is published, it is live, and the site is
          launched; until then it shows &quot;page not found&quot; or &quot;coming soon&quot;.
        </span>
      </p>
      {!readOnly && (
        <>
          <div className="adm-actions" style={{ marginTop: 16 }}>
            {published ? (
              <button className="btn btn-secondary" type="submit" name="intent" value="unpublish" disabled={busy}>
                Unpublish
              </button>
            ) : (
              <button className="btn btn-primary" type="submit" name="intent" value="publish" disabled={busy}>
                Publish
              </button>
            )}
          </div>
          {published && (
            <p className="hint">A published page can&apos;t be saved with a required detail removed. To do that, unpublish it first.</p>
          )}
        </>
      )}
    </Form>
  )
}
