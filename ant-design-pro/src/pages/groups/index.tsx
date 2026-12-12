import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  PageContainer,
  ProFormText,
  ProFormTextArea,
  ProTable,
  type ActionType,
  type ProColumns,
} from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, ColorPicker, Form, Input, Popconfirm, Space, Tag, Typography } from 'antd';
import React, { useRef, useState } from 'react';
import {
  createGroup,
  deleteGroup,
  fetchGroups,
  isTempMailboxGroup,
  updateGroup,
  type GroupItem,
} from '@/services/outlook/groups';
import { useIntl } from '@umijs/max';

const PRESET_COLORS = [
  '#B85C38', '#1677ff', '#52c41a', '#faad14', '#f5222d',
  '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16', '#2f54eb',
  '#a0d911', '#666666',
];

/** 分组颜色格：选色只预览，点「确定」才保存；保存后立刻显示新色，不等刷新。 */
const GroupColorCell: React.FC<{
  row: GroupItem;
  onSave: (hex: string) => Promise<boolean>;
}> = ({ row, onSave }) => {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(row.color || '#666666');
  const [savedColor, setSavedColor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const displayColor = open ? pending : savedColor || row.color || '#666666';
  return (
    <ColorPicker
      open={open}
      value={pending}
      presets={[{ label: '常用颜色', colors: PRESET_COLORS }]}
      onOpenChange={(next) => {
        if (next) setPending(savedColor || row.color || '#666666');
        setOpen(next);
      }}
      onChange={(color) => setPending(color.toHexString())}
      panelRender={(panel) => (
        <div>
          {panel}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              padding: '8px 12px 12px',
            }}
          >
            <Button size="small" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              size="small"
              type="primary"
              loading={saving}
              onClick={async () => {
                if (pending.toLowerCase() === (savedColor || row.color || '').toLowerCase()) {
                  setOpen(false);
                  return;
                }
                setSaving(true);
                const ok = await onSave(pending);
                setSaving(false);
                if (ok) {
                  setSavedColor(pending);
                  setOpen(false);
                }
              }}
            >
              确定
            </Button>
          </div>
        </div>
      )}
    >
      <Space size={8} style={{ cursor: 'pointer' }}>
        <span
          style={{
            width: 16,
            height: 16,
            borderRadius: 4,
            background: displayColor,
            display: 'inline-block',
            border: '1px solid rgba(0,0,0,0.12)',
          }}
        />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {displayColor}
        </Typography.Text>
      </Space>
    </ColorPicker>
  );
};

const GroupsPage: React.FC = () => {
  const { message } = App.useApp();
  const intl = useIntl();
  const queryClient = useQueryClient();
  const actionRef = useRef<ActionType>(null);
  const [editing, setEditing] = useState<GroupItem | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const saveGroupField = async (row: GroupItem, patch: Partial<GroupItem>) => {
    try {
      const res = await updateGroup(row.id, {
        name: patch.name ?? row.name,
        description: row.description || '',
        color: patch.color ?? row.color ?? undefined,
        proxy_url: row.proxy_url || '',
      });
      if (res?.success === false) {
        message.error(
          (typeof res.error === 'object' && res.error?.message) ||
            res.message ||
            '保存失败',
        );
        return false;
      }
      message.success('已保存');
      await reload();
      return true;
    } catch (error: any) {
      message.error(error?.message || '保存失败');
      return false;
    }
  };
  const [createOpen, setCreateOpen] = useState(false);

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: fetchGroups,
  });

  const dataSource = (groupsQuery.data?.groups || []).filter(
    (g) => !isTempMailboxGroup(g),
  );

  const reload = async () => {
    await queryClient.invalidateQueries({ queryKey: ['groups'] });
    actionRef.current?.reload();
  };

  const columns: ProColumns<GroupItem>[] = [
    {
      title: '名称',
      dataIndex: 'name',
      ellipsis: true,
      width: 220,
      render: (_, row) => (
        <Space
          size={8}
          style={{ maxWidth: '100%', minWidth: 0 }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: row.color || '#666',
              display: 'inline-block',
              flexShrink: 0,
            }}
          />
          {renamingId === row.id ? (
            <Input
              size="small"
              autoFocus
              value={renameValue}
              style={{ width: 150 }}
              onChange={(e) => setRenameValue(e.target.value)}
              onPressEnter={async () => {
                const name = renameValue.trim();
                setRenamingId(null);
                if (name && name !== row.name) {
                  await saveGroupField(row, { name });
                }
              }}
              onBlur={() => setRenamingId(null)}
            />
          ) : (
            <Typography.Text
              ellipsis={{ tooltip: '点击改名' }}
              style={{ cursor: 'pointer' }}
              onClick={() => {
                setRenamingId(row.id);
                setRenameValue(row.name);
              }}
            >
              {row.name}
            </Typography.Text>
          )}
          {Number(row.is_system) === 1 ? (
            <Tag color="default" variant="outlined">
              系统
            </Tag>
          ) : null}
        </Space>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      ellipsis: true,
      render: (v) => v || '--',
    },
    {
      title: '账号数',
      dataIndex: 'account_count',
      width: 100,
      search: false,
    },
    {
      title: '颜色',
      dataIndex: 'color',
      width: 140,
      search: false,
      render: (_, row) => (
        <GroupColorCell
          row={row}
          onSave={(hex) => saveGroupField(row, { color: hex })}
        />
      ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 160,
      render: (_, row) => [
        <Button
          key="edit"
          type="link"
          icon={<EditOutlined />}
          onClick={() => setEditing(row)}
        >
          编辑
        </Button>,
        <Popconfirm
          key="delete"
          title="确认删除该分组？"
          description="删除后该分组下账号会迁移到默认分组；系统分组不可删。"
          onConfirm={async () => {
            try {
              const res = await deleteGroup(row.id);
              if (res?.success === false) {
                message.error(
                  (typeof res.error === 'object' && res.error?.message) ||
                    res.message ||
                    '删除失败',
                );
                return;
              }
              message.success('删除成功');
              await reload();
            } catch (error: any) {
              message.error(error?.message || '删除失败');
            }
          }}
        >
          <Button type="link" danger icon={<DeleteOutlined />}>
            删除
          </Button>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <PageContainer
      title={intl.formatMessage({
        id: 'outlook.groups.title',
        defaultMessage: '分组管理',
      })}
      subTitle={intl.formatMessage({
        id: 'outlook.groups.subtitle',
        defaultMessage: '管理账号分组与颜色标识',
      })}
      extra={
        <Space>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              void reload();
            }}
            loading={groupsQuery.isFetching}
          >
            刷新
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            新建分组
          </Button>
        </Space>
      }
    >
      <ProTable<GroupItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={false}
        loading={groupsQuery.isLoading || groupsQuery.isFetching}
        dataSource={dataSource}
        pagination={{ pageSize: 20 }}
        options={false}
        toolBarRender={false}
      />

      <ModalForm
        title="新建分组"
        open={createOpen}
        modalProps={{ destroyOnHidden: true, onCancel: () => setCreateOpen(false) }}
        onOpenChange={setCreateOpen}
        initialValues={{ color: '#B85C38' }}
        onFinish={async (values) => {
          try {
            const res = await createGroup({
              name: values.name,
              description: values.description,
              color: typeof values.color === 'string' ? values.color : values.color?.toHexString?.(),
              proxy_url: values.proxy_url,
            });
            if (res?.success === false) {
              message.error(
                (typeof res.error === 'object' && res.error?.message) ||
                  res.message ||
                  '创建失败',
              );
              return false;
            }
            message.success('创建成功');
            await reload();
            return true;
          } catch (error: any) {
            message.error(error?.message || '创建失败');
            return false;
          }
        }}
      >
        <ProFormText
          name="name"
          label="名称"
          rules={[{ required: true, message: '请输入分组名称' }]}
        />
        <ProFormTextArea name="description" label="描述" />
        <Form.Item name="color" label="颜色"><ColorPicker showText /></Form.Item>
        <ProFormText name="proxy_url" label="代理 URL" />
      </ModalForm>

      <ModalForm
        title="编辑分组"
        open={!!editing}
        key={editing?.id || 'edit'}
        modalProps={{
          destroyOnHidden: true,
          onCancel: () => setEditing(null),
        }}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        initialValues={{
          name: editing?.name,
          description: editing?.description || '',
          color: editing?.color || '#B85C38',
          proxy_url: editing?.proxy_url || '',
        }}
        onFinish={async (values) => {
          if (!editing) return false;
          try {
            const res = await updateGroup(editing.id, {
              name: values.name,
              description: values.description,
              color: typeof values.color === 'string' ? values.color : values.color?.toHexString?.(),
              proxy_url: values.proxy_url,
            });
            if (res?.success === false) {
              message.error(
                (typeof res.error === 'object' && res.error?.message) ||
                  res.message ||
                  '更新失败',
              );
              return false;
            }
            message.success('更新成功');
            setEditing(null);
            await reload();
            return true;
          } catch (error: any) {
            message.error(error?.message || '更新失败');
            return false;
          }
        }}
      >
        <ProFormText
          name="name"
          label="名称"
          rules={[{ required: true, message: '请输入分组名称' }]}
        />
        <ProFormTextArea name="description" label="描述" />
        <Form.Item name="color" label="颜色"><ColorPicker showText /></Form.Item>
        <ProFormText name="proxy_url" label="代理 URL" />
      </ModalForm>
    </PageContainer>
  );
};

export default GroupsPage;
