// Dependencies (design §13.1 restated contracts: the ASN-03 F2 mapping list plus "Selected mapping
// details", including response identifiers, UD-13; FR-DM-01…08; SM-5 actions from allowedActions).
import { useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { MappingItem } from '#shared/dto/mappings.ts';
import { createMappingRequestSchema, mappingItemSchema, updateMappingRequestSchema } from '#shared/dto/mappings.ts';
import type { HttpMethod, ItemAction } from '#shared/enums.ts';
import { HTTP_METHODS } from '#shared/enums.ts';
import { useApp } from '../app/context.tsx';
import { SaveError, useItemSave } from '../app/save.tsx';
import { useLoad } from '../api/hooks.ts';
import { ActionBar } from '../components/ActionBar.tsx';
import { Button } from '../components/Button.tsx';
import { ListDetail, listKeys } from '../components/ListDetail.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { fmtDate } from '../lib/format.ts';
import { t } from '../lib/text.ts';

export function Dependencies() {
  const { api, revision } = useApp();
  const [params, setParams] = useSearchParams();
  const selected = params.get('m');
  const [adding, setAdding] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const headingId = useId();
  const list = useLoad(() => api.call('mappings'), [api, revision]);
  const mappings = list.data?.mappings ?? [];
  const current = mappings.find((m) => m.id === selected) ?? null;
  const select = (id: string | null) => {
    setAdding(false);
    setParams(id ? { m: id } : {});
  };

  const listView = (
    <ul ref={listRef}>
      {mappings.map((m, i) => (
        <li key={m.id}>
          <button
            type="button"
            className="list-item"
            data-list-item
            aria-current={m.id === selected ? 'true' : undefined}
            tabIndex={m.id === selected || (!selected && i === 0) ? 0 : -1}
            onClick={() => select(m.id)}
            onKeyDown={(event) => listKeys(event, listRef.current, (index) => select(mappings[index]?.id ?? null))}
          >
            <span className="list-item__main">{m.name}</span>
            <StatusChip label={m.statusLabel} />
          </button>
        </li>
      ))}
    </ul>
  );

  let detail = null;
  if (adding && list.data) {
    detail = (
      <>
        <h2 id={headingId}>{t('mapping.details')}</h2>
        <MappingForm epoch={list.data.epoch} onSaved={(m) => select(m.id)} />
      </>
    );
  } else if (current) {
    detail = (
      <>
        <h2 id={headingId}>{t('mapping.details')}</h2>
        <MappingDetail key={`${current.id}:${current.version}`} mapping={current} />
      </>
    );
  }

  return (
    <div className="stack">
      <div className="screen-head">
        <h1>{t('nav.dependencies')}</h1>
        <Button
          variant="primary"
          onClick={() => {
            setParams({});
            setAdding(true);
          }}
        >
          {t('card.add_mapping')}
        </Button>
      </div>
      <ListDetail list={listView} detail={detail} detailLabelId={headingId} onClose={() => select(null)} />
    </div>
  );
}

function MappingDetail({ mapping: initial }: { mapping: MappingItem }) {
  const { api } = useApp();
  const [mapping, setMapping] = useState(initial);
  const [editing, setEditing] = useState(false);
  const save = useItemSave(mappingItemSchema, setMapping, 'save.network');
  const envelope = { expectedVersion: mapping.version, epoch: mapping.epoch };
  const parse = (item: unknown) => {
    const parsed = mappingItemSchema.safeParse(item);
    return parsed.success ? parsed.data : null;
  };

  const onAction = (action: ItemAction) => {
    if (action === 'edit_mapping') setEditing(true);
    else if (action === 'verify_mapping' || action === 'unverify_mapping') {
      save.run(action, () => api.call('verifyMapping', { params: { id: mapping.id }, body: { action: action === 'verify_mapping' ? 'verify' : 'unverify', ...envelope } }), (r) => r);
    } else if (action === 'remove_mapping') {
      save.run(action, () => api.call('removeMapping', { params: { id: mapping.id }, body: envelope }), (r) => r);
    } else if (action === 'undo') {
      save.run(action, () => api.call('undo', { params: { type: 'component', id: mapping.id }, body: envelope }), (r) => parse(r.item));
    } else if (action === 'retry_evidence') {
      save.run(action, () => api.call('retryEvidence', { body: { itemRef: { type: 'mapping', id: mapping.id }, epoch: mapping.epoch } }), (r) => parse(r.item));
    }
  };

  if (editing) {
    return (
      <MappingForm
        mapping={mapping}
        epoch={mapping.epoch}
        onSaved={(m) => {
          setMapping(m);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }
  return (
    <div className="stack">
      <h3>{mapping.name}</h3>
      <span className="chips">
        <StatusChip label={mapping.statusLabel} />
      </span>
      {mapping.verified ? <p className="muted small">{t('mapping.verified_by', { name: mapping.verified.by.displayName, date: fmtDate(mapping.verified.at) })}</p> : null}
      {mapping.outdatedReason ? <p className="small">{mapping.outdatedReason}</p> : null}
      <dl className="details">
        <dt>{t('mapping.paths')}</dt>
        <dd>
          {mapping.paths.map((p) => (
            <code key={p} style={{ display: 'block' }}>
              {p}
            </code>
          ))}
        </dd>
        <dt>{t('mapping.endpoints')}</dt>
        <dd>
          {mapping.endpoints.map((e) => (
            <code key={`${e.method} ${e.pathTemplate}`} style={{ display: 'block' }}>{`${e.method} ${e.pathTemplate}`}</code>
          ))}
        </dd>
        <dt>{t('mapping.response_identifiers')}</dt>
        <dd className="chips">
          {mapping.endpoints.flatMap((e) => e.responseIdentifiers).map((id, i) => (
            <code key={`${id}-${i}`}>{id}</code>
          ))}
        </dd>
        <dt>{t('mapping.tasks')}</dt>
        <dd className="chips">
          {mapping.taskIds.map((id) => (
            <span key={id} className="mono">{`#${id}`}</span>
          ))}
        </dd>
      </dl>
      <SaveError error={save.state.error} onRetry={save.state.retry} />
      <ActionBar actions={mapping.allowedActions} evidenceState={mapping.evidenceState} onAction={onAction} busyAction={save.state.busy} />
    </div>
  );
}

interface Row {
  method: HttpMethod;
  path: string;
  ids: string;
}
const blank = (): Row => ({ method: 'GET', path: '', ids: '' });
const withBlank = (rows: Row[]) => (rows.length === 0 || rows[rows.length - 1]?.path || rows[rows.length - 1]?.ids ? [...rows, blank()] : rows);
const split = (value: string) => value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);

/** Add or edit a mapping. The component name comes from the first file path for a new mapping. */
function MappingForm({ mapping, epoch, onSaved, onCancel }: { mapping?: MappingItem; epoch: number; onSaved: (m: MappingItem) => void; onCancel?: () => void }) {
  const { api } = useApp();
  const legendId = useId();
  const idsLabelId = useId();
  const [paths, setPaths] = useState((mapping?.paths ?? []).join('\n'));
  const [rows, setRows] = useState<Row[]>(withBlank((mapping?.endpoints ?? []).map((e) => ({ method: e.method, path: e.pathTemplate, ids: e.responseIdentifiers.join(', ') }))));
  const [tasks, setTasks] = useState((mapping?.taskIds ?? []).join(', '));
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const save = useItemSave(mappingItemSchema, onSaved, 'save.network');

  const submit = () => {
    const pathList = paths.split('\n').map((p) => p.trim()).filter(Boolean);
    const fields = {
      name: mapping?.name ?? (pathList[0]?.split('/').pop() ?? '').replace(/\.[^.]+$/, ''),
      paths: pathList,
      endpoints: rows.filter((r) => r.path || r.ids).map((r) => ({ method: r.method, pathTemplate: r.path.trim(), responseIdentifiers: split(r.ids) })),
      taskIds: split(tasks).map(Number),
    };
    const parsed = mapping ? updateMappingRequestSchema.safeParse({ ...fields, expectedVersion: mapping.version, epoch }) : createMappingRequestSchema.safeParse({ ...fields, epoch });
    if (!parsed.success) {
      setInvalid(new Set(parsed.error.issues.map((i) => (i.path[0] === 'name' ? 'paths' : String(i.path[0])))));
      return;
    }
    setInvalid(new Set());
    if (mapping) save.run('edit_mapping', () => api.call('updateMapping', { params: { id: mapping.id }, body: { ...fields, expectedVersion: mapping.version, epoch } }), (r) => r);
    else save.run('edit_mapping', () => api.call('createMapping', { body: { ...fields, epoch } }), (r) => r);
  };

  const flag = (name: string) => (invalid.has(name) ? 'true' : undefined);
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onCancel) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <label className="field">
        {t('mapping.paths')}
        <textarea rows={3} value={paths} onChange={(e) => setPaths(e.target.value)} aria-invalid={flag('paths')} className="mono" />
      </label>
      <fieldset>
        <legend id={legendId}>{t('mapping.endpoints')}</legend>
        <span id={idsLabelId} className="small muted">
          {t('mapping.response_identifiers')}
        </span>
        {rows.map((row, i) => (
          <div key={i} className="endpoint-row">
            <select aria-labelledby={legendId} value={row.method} onChange={(e) => setRows(withBlank(rows.map((r, j) => (j === i ? { ...r, method: e.target.value as HttpMethod } : r))))}>
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              aria-labelledby={legendId}
              className="mono"
              value={row.path}
              aria-invalid={flag('endpoints')}
              onChange={(e) => setRows(withBlank(rows.map((r, j) => (j === i ? { ...r, path: e.target.value } : r))))}
            />
            <input
              aria-labelledby={idsLabelId}
              className="mono"
              value={row.ids}
              aria-invalid={flag('endpoints')}
              onChange={(e) => setRows(withBlank(rows.map((r, j) => (j === i ? { ...r, ids: e.target.value } : r))))}
            />
          </div>
        ))}
      </fieldset>
      <label className="field">
        {t('mapping.tasks')}
        <input value={tasks} onChange={(e) => setTasks(e.target.value)} aria-invalid={flag('taskIds')} className="mono" />
      </label>
      <SaveError error={save.state.error} onRetry={save.state.retry} />
      <span>
        <Button type="submit" variant="primary" busy={save.state.busy !== null}>
          {t('action.save')}
        </Button>
      </span>
    </form>
  );
}
