import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Select, SettingRow, Switch, TextField, type SelectOption } from 'pergola';
import { BlockedGroup } from '@/features/routing/components/BlockedGroup';
import { configFieldDomId } from '../../searchIndex';
import { resolveRowSpans } from './rowSpans';
import styles from './Field.module.scss';

const cx = (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' ');

/* ======================================================================
   设置行：开关 / 输入 / 下拉 / 区块编辑器共用同一副骨架——
   左列「标题 + 说明 + 错误」，右列控件；只有控件槽的内容不同。
   行收进 SettingList（圆角容器 + 发丝分隔线），宽容器下两列排布。
   ====================================================================== */

type SettingCopy = {
  /** 搜索锚点：行本身即锚点（DOM id 见 configFieldDomId）。 */
  fieldId: string;
  label: string;
  description?: ReactNode;
  error?: string;
  /**
   * 两列布局下独占一整行——只为语义而设（长 URL、总开关置顶）。
   * 落单的行（末尾或下一项独占）由 SettingList 自动补成整行，无需手动凑奇偶。
   */
  wide?: boolean;
};

type ControlSize = 'sm' | 'md' | 'lg';

/** 行的单元格：搜索锚点与脉冲高亮的宿主，两列网格的占位也由它决定。 */
function Row({
  fieldId,
  wide,
  children,
}: {
  fieldId: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div id={configFieldDomId(fieldId)} className={cx(styles.row, wide && styles.rowWide)}>
      {children}
    </div>
  );
}

export function ToggleSetting({
  fieldId,
  label,
  description,
  wide,
  checked,
  disabled = false,
  onChange,
}: Omit<SettingCopy, 'error'> & {
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Row fieldId={fieldId} wide={wide}>
      <BlockedGroup blocked={disabled}>
        <SettingRow label={label} description={description}>
          <Switch hideLabel label={label} checked={checked} onChange={onChange} />
        </SettingRow>
      </BlockedGroup>
    </Row>
  );
}

type NativeInputProps = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'placeholder' | 'min' | 'max' | 'autoComplete'
>;

export function TextSetting({
  fieldId,
  label,
  description,
  error,
  wide,
  value,
  onChange,
  size = 'md',
  adornment,
  ...input
}: SettingCopy &
  NativeInputProps & {
    value: string;
    disabled?: boolean;
    onChange: (value: string) => void;
    /** sm = 数字 / 时长；md = 普通文本；lg = URL、路径、UA 等长文本。 */
    size?: ControlSize;
    /** 输入框内右侧的状态标记（如 keepalive 为 0 时的「已禁用」）。 */
    adornment?: ReactNode;
  }) {
  return (
    <Row fieldId={fieldId} wide={wide}>
      <SettingRow label={label} description={description} error={error} controlWidth={size}>
        <TextField
          {...input}
          value={value}
          onValueChange={onChange}
          suffix={adornment}
          spellCheck={false}
        />
      </SettingRow>
    </Row>
  );
}

export function SelectSetting<T extends string>({
  fieldId,
  label,
  description,
  error,
  wide,
  value,
  options,
  disabled,
  onChange,
  size = 'md',
}: SettingCopy & {
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  disabled?: boolean;
  onChange: (value: T) => void;
  size?: ControlSize;
}) {
  return (
    <Row fieldId={fieldId} wide={wide}>
      <SettingRow label={label} description={description} error={error} controlWidth={size}>
        <Select
          width="full"
          value={value}
          options={options}
          disabled={disabled}
          onChange={onChange}
        />
      </SettingRow>
    </Row>
  );
}

export type BlockSettingA11y = { describedBy?: string; invalid: boolean };

/**
 * 区块编辑器行（字符串列表、ICE 服务器等）：标题与说明在上，编辑器在下独占整行。
 * 编辑器外包 role="group"，以标题命名、以说明/错误描述；
 * children 传函数时可拿到 describedBy 自行挂到内部控件上。
 */
export function BlockSetting({
  fieldId,
  label,
  description,
  error,
  children,
}: Omit<SettingCopy, 'wide'> & {
  children: ReactNode | ((a11y: BlockSettingA11y) => ReactNode);
}) {
  const id = useId();
  const labelId = `${id}-${fieldId}-label`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const a11y = {
    describedBy:
      [error ? errorId : '', description ? hintId : ''].filter(Boolean).join(' ') || undefined,
    invalid: Boolean(error),
  };
  return (
    <Row fieldId={fieldId} wide>
      <div className={styles.block}>
        <div className={styles.blockCopy}>
          <span id={labelId} className={styles.blockTitle}>
            {label}
          </span>
          {description ? (
            <div id={hintId} className={styles.fieldHint}>
              {description}
            </div>
          ) : null}
          {error ? (
            <div id={errorId} className={styles.fieldError} role="alert">
              {error}
            </div>
          ) : null}
        </div>
        <div
          role="group"
          aria-labelledby={labelId}
          aria-describedby={a11y.describedBy}
          aria-invalid={a11y.invalid || undefined}
        >
          {typeof children === 'function' ? children(a11y) : children}
        </div>
      </div>
    </Row>
  );
}

/** 自带标题区的区块（如 API 密钥卡片编辑器）：只提供锚点与整行单元格，不渲染标题。 */
export function SettingCell({ fieldId, children }: { fieldId: string; children: ReactNode }) {
  return (
    <Row fieldId={fieldId} wide>
      <div className={styles.block}>{children}</div>
    </Row>
  );
}

type RowElement = ReactElement<{ wide?: boolean; children?: ReactNode }>;

/** 展开 Fragment（如 TLS 开启后才出现的证书/私钥两行），并给嵌套项加前缀防 key 冲突。 */
function flattenRows(children: ReactNode, prefix = ''): RowElement[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ wide?: boolean; children?: ReactNode }>(child)) return [];
    if (child.type === Fragment) {
      return flattenRows(child.props.children, `${prefix}${String(child.key)}/`);
    }
    return [prefix ? cloneElement(child, { key: `${prefix}${String(child.key)}` }) : child];
  });
}

const isFullRow = (row: RowElement) =>
  row.type === BlockSetting || row.type === SettingCell || Boolean(row.props.wide);

/**
 * 设置组：可选的组标题 + 一个圆角列表容器。容器宽度足够时行两列排布，
 * 窄屏单列、输入行改为上下堆叠（容器查询，随侧栏收起/折叠组缩进自适应）。
 * 两列配对只读直接子元素的 props.wide（及 BlockSetting / SettingCell 类型），
 * 包装组件若要占整行，须在调用处显式传 wide。
 */
export function SettingList({
  title,
  description,
  children,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const rows = flattenRows(children);
  const spans = resolveRowSpans(rows.map(isFullRow));
  // 有组标题才是带名分区；无标题时只是一个列表容器。
  const Group = title ? 'section' : 'div';
  return (
    <Group className={styles.group}>
      {title ? (
        <header className={styles.groupHeader}>
          <h3 className={styles.groupTitle}>{title}</h3>
          {description ? <p className={styles.groupDescription}>{description}</p> : null}
        </header>
      ) : null}
      <div className={styles.list}>
        {rows.map((row, index) =>
          spans[index] && !isFullRow(row) ? cloneElement(row, { wide: true }) : row
        )}
      </div>
    </Group>
  );
}

/* ---------- 布局与区块编辑器内部原语 ---------- */

export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className={styles.fieldGrid}>{children}</div>;
}

export function FieldStack({ children }: { children: ReactNode }) {
  return <div className={styles.fieldStack}>{children}</div>;
}

// Stable, stateless anchor around a searchable block that is not a setting row
// (payload rule groups). Search jumps target its DOM id and pulse-highlight it.
export function FieldAnchor({ fieldId, children }: { fieldId: string; children: ReactNode }) {
  return (
    <div id={configFieldDomId(fieldId)} className={styles.fieldAnchor}>
      {children}
    </div>
  );
}

/** 独立的提示行（SettingCell 里编辑器上方的说明等）。 */
export function FieldHint({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div id={id} className={styles.fieldHint}>
      {children}
    </div>
  );
}
