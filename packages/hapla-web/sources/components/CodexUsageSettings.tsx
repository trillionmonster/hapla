import * as React from 'react';
import { Text } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Item } from '@/components/Item';
import { ItemGroup } from '@/components/ItemGroup';
import { ItemList } from '@/components/ItemList';
import { CodexQuotaPanel } from '@/components/CodexQuotaPanel';
import { useAllMachines } from '@/sync/storage';
import { isMachineOnline } from '@/utils/machineUtils';
import { useUnistyles } from 'react-native-unistyles';

export default function CodexUsageSettings() {
    const machines = useAllMachines({ includeOffline: true });
    const focused = useIsFocused();
    const { theme } = useUnistyles();
    const [machineId, setMachineId] = React.useState<string | null>(null);
    const sorted = React.useMemo(() => [...machines].sort((a, b) => Number(isMachineOnline(b)) - Number(isMachineOnline(a))), [machines]);
    const selected = sorted.find(machine => machine.id === machineId) ?? sorted[0];
    return <ItemList style={{ paddingTop: 0 }}>
        <ItemGroup title="执行器" footer="额度属于执行器当前登录的 Codex 账户，同一账户的会话共享额度。">
            {sorted.map(machine => <Item key={machine.id}
                title={machine.metadata?.displayName || machine.metadata?.host || `执行器 ${machine.id.slice(0, 8)}`}
                subtitle={isMachineOnline(machine) ? '在线' : '离线'}
                detail={machine.id === selected?.id ? '当前选择' : undefined}
                selected={machine.id === selected?.id} showChevron={false}
                onPress={() => setMachineId(machine.id)} />)}
            {!sorted.length && <Text style={{ padding: 16, color: theme.colors.textSecondary }}>尚未连接执行器。连接并登录 Codex 后可在这里查看额度。</Text>}
        </ItemGroup>
        {selected && <CodexQuotaPanel key={selected.id} machineId={selected.id}
            machineName={selected.metadata?.displayName || selected.metadata?.host || `执行器 ${selected.id.slice(0, 8)}`}
            online={isMachineOnline(selected)} focused={focused} />}
    </ItemList>;
}
