import { useQuery } from '@tanstack/react-query';
import {
  App,
  Button,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
} from 'antd';
import React, { useEffect, useMemo, useState } from 'react';
import {
  deleteAccount,
  fetchAccount,
  fetchProviders,
  pickAccountErrorMessage,
  updateAccount,
  type AccountItem,
} from '@/services/outlook/accounts';
import { fetchGroups, isTempMailboxGroup } from '@/services/outlook/groups';
import {
  batchManageAccountTags,
  fetchTags,
  type TagItem,
} from '@/services/outlook/tags';
import { ACCOUNT_STATUS_OPTIONS } from '@/utils/statusLabels';

const normalizeTags = (
  tags?: Array<{ id?: number; name?: string; color?: string } | string>,
): TagItem[] =>
  (tags || []).map((t) =>
    typeof t === 'string' ? { id: 0, name: t } : (t as TagItem),
  );

/** 单账号编辑弹窗（仿池2）：账号管理页和邮箱页共用 */
export default function AccountEditModal({
  account,
  onClose,
  onSaved,
}: {
  account: AccountItem | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [accountType, setAccountType] = useState('outlook');
  const isImap = accountType.toLowerCase() === 'imap';

  const groupsQuery = useQuery({ queryKey: ['groups'], queryFn: fetchGroups });
  const tagsQuery = useQuery({ queryKey: ['tags'], queryFn: fetchTags });
  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: fetchProviders,
  });

  const groupOptions = useMemo(
    () =>
      (groupsQuery.data?.groups || [])
        .filter((g: any) => !isTempMailboxGroup(g))
        .map((g: any) => ({
          label: `${g.name} (${g.account_count || 0})`,
          value: g.id,
        })),
    [groupsQuery.data],
  );
  const tagOptions = useMemo(
    () =>
      (tagsQuery.data?.tags || []).map((t: TagItem) => ({
        label: t.name,
        value: t.id,
      })),
    [tagsQuery.data],
  );
  const providerOptions = useMemo(() => {
    const list = providersQuery.data?.providers || [];
    if (!list.length) {
      return [
        { label: 'Outlook', value: 'outlook' },
        { label: '自定义 IMAP', value: 'custom' },
      ];
    }
    return list.map((p: any) => ({ label: p.label || p.key, value: p.key }));
  }, [providersQuery.data]);

  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    setAccountType(account.account_type || 'outlook');
    setLoading(true);
    fetchAccount(account.id)
      .then((res) => {
        if (cancelled) return;
        if (res?.success === false || !res.account) {
          message.error(pickAccountErrorMessage(res, '加载账号失败'));
          onClose();
          return;
        }
        const acc: any = res.account;
        setAccountType(acc.account_type || 'outlook');
        form.setFieldsValue({
          email: acc.email,
          password: '',
          client_id: acc.client_id || '',
          refresh_token: '',
          group_id: acc.group_id || undefined,
          remark: acc.remark || '',
          status: acc.status || 'active',
          provider: acc.provider || 'outlook',
          imap_host: acc.imap_host || '',
          imap_port: acc.imap_port || 993,
          telegram_push_enabled: !!acc.telegram_push_enabled,
          tag_ids: normalizeTags(acc.tags)
            .map((t) => t.id)
            .filter((id): id is number => typeof id === 'number' && id > 0),
        });
      })
      .catch((error: any) => {
        if (!cancelled) {
          message.error(error?.message || '加载账号失败');
          onClose();
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id]);

  const close = () => {
    form.resetFields();
    onClose();
  };

  const save = async () => {
    if (!account) return;
    try {
      const values = await form.validateFields();
      const body: Record<string, any> = {
        email: String(values.email || '').trim(),
        group_id: values.group_id,
        remark: values.remark || '',
        status: values.status || 'active',
        telegram_push_enabled: !!values.telegram_push_enabled,
      };
      if (values.password) body.password = values.password;
      if (values.client_id) body.client_id = values.client_id;
      if (values.refresh_token) body.refresh_token = values.refresh_token;
      if (isImap) {
        if (values.imap_host) body.imap_host = values.imap_host;
        if (values.imap_port) body.imap_port = values.imap_port;
      }
      setLoading(true);
      const res = await updateAccount(account.id, body);
      if (res?.success === false) {
        message.error(pickAccountErrorMessage(res, '更新失败'));
        return;
      }
      const before = new Set(
        normalizeTags(account.tags)
          .map((t) => t.id)
          .filter((id): id is number => typeof id === 'number' && id > 0),
      );
      const after = new Set<number>(values.tag_ids || []);
      for (const tagId of after) {
        if (!before.has(tagId)) {
          await batchManageAccountTags([account.id], tagId, 'add');
        }
      }
      for (const tagId of before) {
        if (!after.has(tagId)) {
          await batchManageAccountTags([account.id], tagId, 'remove');
        }
      }
      message.success(res.message || '账号更新成功');
      close();
      onSaved?.();
    } catch (error: any) {
      if (error?.errorFields) return;
      message.error(
        pickAccountErrorMessage(error?.response?.data, error?.message || '更新失败'),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title={`编辑账号 · ${account?.email || ''}`}
      open={!!account}
      destroyOnHidden
      width={680}
      onCancel={close}
      footer={[
        <Popconfirm
          key="delete"
          title="确认删除该账号？"
          description="只删池1里的账号记录，不删邮箱本身。"
          okText="删除"
          okButtonProps={{ danger: true }}
          onConfirm={async () => {
            if (!account) return;
            const res = await deleteAccount(account.id);
            if (res?.success === false) {
              message.error(pickAccountErrorMessage(res, '删除失败'));
              return;
            }
            message.success('账号已删除');
            close();
            onSaved?.();
          }}
        >
          <Button danger style={{ float: 'left' }}>
            删除账号
          </Button>
        </Popconfirm>,
        <Button key="cancel" onClick={close}>
          取消
        </Button>,
        <Button key="save" type="primary" loading={loading} onClick={() => void save()}>
          保存
        </Button>,
      ]}
    >
      <Form form={form} layout="vertical" disabled={loading}>
        <Divider orientation="left" plain>
          基础信息
        </Divider>
        <Form.Item
          name="email"
          label="邮箱地址"
          rules={[{ required: true, message: '邮箱不能为空' }]}
        >
          <Input />
        </Form.Item>
        <Space size={16} style={{ display: 'flex' }}>
          <Form.Item name="provider" label="邮箱类型" style={{ flex: 1 }}>
            <Select options={providerOptions} disabled />
          </Form.Item>
          <Form.Item
            name="group_id"
            label="所属分组"
            rules={[{ required: true, message: '请选择分组' }]}
            style={{ flex: 1 }}
          >
            <Select options={groupOptions} loading={groupsQuery.isLoading} />
          </Form.Item>
          <Form.Item name="status" label="状态" style={{ flex: 1 }}>
            <Select options={ACCOUNT_STATUS_OPTIONS} />
          </Form.Item>
        </Space>
        <Form.Item name="tag_ids" label="标签">
          <Select
            mode="multiple"
            allowClear
            placeholder="选择标签"
            options={tagOptions}
            loading={tagsQuery.isLoading}
          />
        </Form.Item>
        <Divider orientation="left" plain>
          认证信息
        </Divider>
        <Form.Item
          name="password"
          label={isImap ? 'IMAP 授权码 / 应用密码' : '密码'}
          extra="留空则不修改"
        >
          <Input.Password placeholder="留空则不修改" />
        </Form.Item>
        {!isImap ? (
          <>
            <Form.Item name="client_id" label="Client ID">
              <Input />
            </Form.Item>
            <Form.Item
              name="refresh_token"
              label="Refresh Token"
              extra="留空则不修改；修改 Client ID 时必须同时填写"
            >
              <Input.Password placeholder="留空则不修改" />
            </Form.Item>
          </>
        ) : (
          <Space size={16} style={{ display: 'flex' }}>
            <Form.Item name="imap_host" label="IMAP 服务器" style={{ flex: 2 }}>
              <Input placeholder="imap.example.com" />
            </Form.Item>
            <Form.Item name="imap_port" label="IMAP 端口" style={{ flex: 1 }}>
              <InputNumber min={1} max={65535} style={{ width: '100%' }} />
            </Form.Item>
          </Space>
        )}
        <Divider orientation="left" plain>
          备注与通知
        </Divider>
        <Form.Item name="remark" label="备注（名字）">
          <Input.TextArea rows={2} maxLength={200} showCount />
        </Form.Item>
        <Form.Item
          name="telegram_push_enabled"
          label="Telegram 通知"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
}
