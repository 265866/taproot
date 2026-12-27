import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  FormField,
  IconButton,
  IconChevronDown,
  IconChevronUp,
  IconPlus,
  IconTrash,
  Select,
  TextField,
} from 'pergola';
import {
  ERROR_RULE_ACTIONS,
  createErrorMatch,
  createErrorRule,
  isInvalidErrorMatch,
  moveErrorRule,
  validateErrorRule,
  type ErrorRuleDraft,
} from './errorRules';
import { TextArea } from '../components/TextArea';
import { useMaskedField } from '../hooks/useMaskedField';
import styles from './ErrorRulesEditor.module.scss';

export interface ErrorRulesEditorProps {
  rules: ErrorRuleDraft[];
  onChange: (rules: ErrorRuleDraft[]) => void;
  disabled: boolean;
}

const actions: readonly string[] = ERROR_RULE_ACTIONS;
const key = 'auth_files.error_rules';

/** What a change moves the focus to, by its `data-focus`. */
const statusOf = (ruleId: string) => `${ruleId}-status`;
const valueOf = (matchId: string) => `${matchId}-value`;
const addMatchOf = (ruleId: string) => `${ruleId}-add-match`;
const ADD_RULE = 'add-rule';

export function ErrorRulesEditor({ rules, onChange, disabled }: ErrorRulesEditorProps) {
  const { t } = useTranslation();
  const { shown, hint } = useMaskedField();
  const id = useId();
  const counter = useRef(0);
  const pendingFocus = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const nextId = () => `${id}-draft-${++counter.current}`;

  useEffect(() => {
    if (!pendingFocus.current) return;
    root.current
      ?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(pendingFocus.current)}"]`)
      ?.focus();
    pendingFocus.current = null;
  }, [rules]);

  const update = (rule: ErrorRuleDraft) => {
    onChange(rules.map((item) => (item.id === rule.id ? rule : item)));
  };

  return (
    <div ref={root} className={styles.editor}>
      <p className={styles.text}>{t(`${key}.hint`)}</p>
      {rules.length === 0 && <p className={styles.text}>{t(`${key}.empty`)}</p>}
      {rules.map((rule, index) => {
        const error = touched.has(rule.id) ? validateErrorRule(rule) : null;
        const errorId = `${id}-${rule.id}-error`;
        const statusError = error === `${key}.invalidStatus`;
        const matchError = error === `${key}.invalidMatch`;
        return (
          <div
            key={rule.id}
            role="group"
            aria-labelledby={`${id}-${rule.id}-title`}
            aria-describedby={error ? errorId : undefined}
            className={styles.rule}
            onBlur={() => setTouched((previous) => new Set(previous).add(rule.id))}
          >
            <div className={styles.ruleHead}>
              <span id={`${id}-${rule.id}-title`}>{t(`${key}.rule`, { number: index + 1 })}</span>
              <div className={styles.ruleActions}>
                {([-1, 1] as const).map((direction) => (
                  <IconButton
                    key={direction}
                    label={t(`${key}.${direction === -1 ? 'moveUp' : 'moveDown'}`)}
                    icon={
                      direction === -1 ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />
                    }
                    disabled={
                      disabled || (direction === -1 ? index === 0 : index === rules.length - 1)
                    }
                    onClick={() => {
                      pendingFocus.current = statusOf(rule.id);
                      onChange(moveErrorRule(rules, rule.id, direction));
                    }}
                  />
                ))}
                <IconButton
                  variant="danger-quiet"
                  label={t(`${key}.removeRule`)}
                  icon={<IconTrash size={16} />}
                  disabled={disabled}
                  onClick={() => {
                    const neighbor = rules[index + 1] ?? rules[index - 1];
                    pendingFocus.current = neighbor ? statusOf(neighbor.id) : ADD_RULE;
                    onChange(rules.filter((item) => item.id !== rule.id));
                  }}
                />
              </div>
            </div>
            <div className={styles.ruleFields}>
              <FormField label={t(`${key}.status`)} hint={hint(rule.status)}>
                <TextField
                  data-focus={statusOf(rule.id)}
                  inputMode="numeric"
                  {...shown(rule.status)}
                  disabled={disabled}
                  invalid={statusError}
                  aria-describedby={statusError ? errorId : undefined}
                  onValueChange={(status) => update({ ...rule, status })}
                />
              </FormField>
              <FormField label={t(`${key}.action`)}>
                <Select
                  value={rule.action || null}
                  placeholder={t(`${key}.selectAction`)}
                  missingLabel={(action) => shown(action).value}
                  disabled={disabled}
                  invalid={error === `${key}.invalidAction`}
                  options={actions.map((action) => ({
                    value: action,
                    label: t(`${key}.actions.${action}`),
                  }))}
                  onChange={(action) => update({ ...rule, action })}
                />
              </FormField>
            </div>
            {rule.matches.map((match, matchIndex) => {
              const invalid = matchError && isInvalidErrorMatch(rule, match);
              const change = (patch: Partial<typeof match>) =>
                update({
                  ...rule,
                  matches: rule.matches.map((item) =>
                    item.id === match.id ? { ...item, ...patch } : item
                  ),
                });
              return (
                <div key={match.id} className={styles.matchRow}>
                  <FormField label={t(`${key}.matchType`)}>
                    <Select<'text' | 'regex'>
                      value={match.kind}
                      disabled={disabled}
                      options={[
                        { value: 'text', label: t(`${key}.text`) },
                        { value: 'regex', label: t(`${key}.regex`) },
                      ]}
                      onChange={(kind) => change({ kind })}
                    />
                  </FormField>
                  <FormField
                    label={t(`${key}.matchValue`)}
                    hint={hint(
                      match.value,
                      match.kind === 'regex' ? t(`${key}.regexHint`) : undefined
                    )}
                  >
                    <TextArea
                      data-focus={valueOf(match.id)}
                      rows={1}
                      {...shown(match.value)}
                      disabled={disabled}
                      aria-invalid={invalid || undefined}
                      aria-describedby={invalid ? errorId : undefined}
                      onValueChange={(value) => change({ value })}
                    />
                  </FormField>
                  <IconButton
                    variant="danger-quiet"
                    className={styles.removeMatch}
                    label={t(`${key}.removeMatch`)}
                    icon={<IconTrash size={16} />}
                    disabled={disabled}
                    onClick={() => {
                      const neighbor = rule.matches[matchIndex + 1] ?? rule.matches[matchIndex - 1];
                      pendingFocus.current = neighbor ? valueOf(neighbor.id) : addMatchOf(rule.id);
                      update({
                        ...rule,
                        matches: rule.matches.filter((item) => item.id !== match.id),
                      });
                    }}
                  />
                </div>
              );
            })}
            <Button
              data-focus={addMatchOf(rule.id)}
              size="sm"
              icon={<IconPlus size={14} />}
              disabled={disabled}
              onClick={() => {
                const match = createErrorMatch(nextId());
                pendingFocus.current = valueOf(match.id);
                update({ ...rule, matches: [...rule.matches, match] });
              }}
            >
              {t(`${key}.addMatch`)}
            </Button>
            {error && (
              <div id={errorId}>
                <Callout tone="danger" look="line" announce="soon">
                  {t(error)}
                </Callout>
              </div>
            )}
          </div>
        );
      })}
      <Button
        data-focus={ADD_RULE}
        size="sm"
        icon={<IconPlus size={14} />}
        disabled={disabled}
        onClick={() => {
          const rule = createErrorRule(nextId());
          pendingFocus.current = statusOf(rule.id);
          onChange([...rules, rule]);
        }}
      >
        {t(`${key}.addRule`)}
      </Button>
    </div>
  );
}
