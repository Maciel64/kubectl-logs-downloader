import { execSync } from 'child_process';
import prompts from 'prompts';
import fs from 'fs';
import path from 'path';

const CONFIG_FILE = path.join(process.cwd(), '.kubelog.json');

interface Config {
    context: string;
    namespace: string;
    downloadPath?: string;
    selectedPods?: string[];
}

function run(cmd: string): string {
    try {
        return execSync(cmd, { encoding: 'utf-8' }).trim();
    } catch (e) {
        console.error(`Erro ao executar o comando: ${cmd}`);
        process.exit(1);
    }
}

function loadConfig(): Config | null {
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
        }
    } catch {}
    return null;
}

function saveConfig(config: Config): void {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

function clearConfig(): void {
    try {
        fs.unlinkSync(CONFIG_FILE);
    } catch {}
}

function downloadLogs(pods: string[], namespace: string, downloadPath: string | undefined): void {
    if (downloadPath && downloadPath !== '.') {
        fs.mkdirSync(downloadPath, { recursive: true });
    }

    for (const pod of pods) {
        const logFilePath = path.join(downloadPath || '.', `${pod}.log`);
        console.log(`\nBaixando logs do pod ${pod} para ${logFilePath}...`);

        try {
            execSync(`kubectl logs ${pod} -n ${namespace} > ${JSON.stringify(logFilePath)}`);
            console.log(`Logs baixados com sucesso: ${logFilePath}`);
        } catch (e) {
            console.error(`Erro ao baixar logs do pod ${pod}. Pode ser que ele tenha múltiplos containers.`);
            console.log('Tentando com --all-containers...');
            try {
                execSync(`kubectl logs ${pod} -n ${namespace} --all-containers > ${JSON.stringify(logFilePath)}`);
                console.log(`Logs de todos os containers baixados com sucesso: ${logFilePath}`);
            } catch (e2) {
                console.error(`Falha ao baixar logs. Verifique o pod com o comando: kubectl logs ${pod} -n ${namespace}`);
            }
        }
    }
}

async function selectContextAndNamespace(): Promise<{ context: string; namespace: string }> {
    const contexts = run('kubectl config get-contexts -o name').split('\n').filter(Boolean);

    if (contexts.length === 0) {
        console.log('Nenhum contexto do kubectl encontrado.');
        process.exit(1);
    }

    const { context } = await prompts({
        type: 'select',
        name: 'context',
        message: 'Selecione o Environment (Contexto):',
        choices: contexts.map(c => ({ title: c, value: c }))
    });

    if (!context) {
        console.log('Operação cancelada.');
        process.exit(1);
    }

    console.log(`Alterando para o contexto: ${context}...`);
    run(`kubectl config use-context ${context}`);

    console.log('\nBuscando namespaces...');
    const namespaces = run('kubectl get namespaces -o custom-columns=NAME:.metadata.name --no-headers').split('\n').filter(Boolean);

    const { namespace } = await prompts({
        type: 'select',
        name: 'namespace',
        message: 'Selecione o Namespace:',
        choices: namespaces.map(n => ({ title: n, value: n }))
    });

    if (!namespace) {
        console.log('Operação cancelada.');
        process.exit(1);
    }

    return { context, namespace };
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);

    if (args.includes('--help')) {
        console.log(`Uso: npx kubelog | bunx kubelog [opções]

Opções:
  -p, --previous   Baixa novamente os logs da última execução
  --help           Exibe esta mensagem de ajuda`);
        return;
    }

    const isPrevious = args.includes('-p') || args.includes('--previous');

    if (isPrevious) {
        const config = loadConfig();
        if (!config || !config.selectedPods || config.selectedPods.length === 0) {
            console.log('Nenhuma execução anterior encontrada. Execute sem -p primeiro.');
            return;
        }
        console.log(`Re-baixando logs de ${config.context}/${config.namespace}...`);
        run(`kubectl config use-context ${config.context}`);
        downloadLogs(config.selectedPods, config.namespace, config.downloadPath);
        console.log('\nLogs baixados com sucesso!');
        return;
    }

    let config = loadConfig();
    let context: string;
    let namespace: string;

    if (config) {
        const { action } = await prompts({
            type: 'select',
            name: 'action',
            message: `Configuração salva: ${config.context}/${config.namespace}`,
            choices: [
                { title: 'Usar configuração salva', value: 'use' },
                { title: '[x] Limpar e selecionar novo projeto/namespace', value: 'clear' },
                { title: 'Sair', value: 'exit' }
            ]
        });

        if (!action || action === 'exit') {
            console.log('Operação cancelada.');
            return;
        }

        if (action === 'clear') {
            clearConfig();
            config = null;
        }
    }

    let downloadPath: string | undefined;

    if (!config) {
        const result = await selectContextAndNamespace();
        context = result.context;
        namespace = result.namespace;
    } else {
        context = config.context;
        namespace = config.namespace;
        downloadPath = config.downloadPath;
        console.log(`Usando contexto: ${context}, namespace: ${namespace}`);
        run(`kubectl config use-context ${context}`);
    }

    if (!downloadPath) {
        const { destPath } = await prompts({
            type: 'text',
            name: 'destPath',
            message: 'Pasta de destino dos logs:',
            initial: '.'
        });

        if (!destPath) {
            console.log('Operação cancelada.');
            return;
        }

        downloadPath = destPath;
    }

    console.log(`\nBuscando pods no namespace ${namespace}...`);
    const pods = run(`kubectl get pods -n ${namespace} -o custom-columns=NAME:.metadata.name --no-headers`).split('\n').filter(Boolean);

    if (pods.length === 0) {
        console.log('Nenhum pod encontrado neste namespace.');
        return;
    }

    const { selectedPods } = await prompts({
        type: 'autocompleteMultiselect',
        name: 'selectedPods',
        message: 'Selecione os Pods:',
        choices: pods.map(p => ({ title: p, value: p })),
        min: 1,
        instructions: 'Espaço: marcar/desmarcar | Enter: confirmar',
    } as any);

    if (!selectedPods || selectedPods.length === 0) {
        console.log('Operação cancelada.');
        return;
    }

    downloadLogs(selectedPods, namespace, downloadPath);

    if (!loadConfig()) {
        saveConfig({ context, namespace, ...(downloadPath ? { downloadPath } : {}), selectedPods });
        console.log(`\nConfiguração salva em ${CONFIG_FILE}`);
        console.log('Na próxima execução a configuração será reutilizada automaticamente.');
    } else {
        saveConfig({ ...loadConfig()!, selectedPods });
    }
}

main().catch(console.error);
