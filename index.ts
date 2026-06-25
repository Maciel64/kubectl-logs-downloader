import { execSync } from 'child_process';
import prompts from 'prompts';
import fs from 'fs';

function run(cmd: string): string {
    try {
        return execSync(cmd, { encoding: 'utf-8' }).trim();
    } catch (e) {
        console.error(`Erro ao executar o comando: ${cmd}`);
        process.exit(1);
    }
}

async function main(): Promise<void> {
    console.log('Buscando contextos (envs) disponíveis...');
    
    // 1. Listar contextos (Environments)
    const contexts = run('kubectl config get-contexts -o name').split('\n').filter(Boolean);
    
    if (contexts.length === 0) {
        console.log('Nenhum contexto do kubectl encontrado.');
        return;
    }

    const { context } = await prompts({
        type: 'select',
        name: 'context',
        message: 'Selecione o Environment (Contexto):',
        choices: contexts.map(c => ({ title: c, value: c }))
    });

    if (!context) {
        console.log('Operação cancelada.');
        return;
    }
    
    console.log(`Alterando para o contexto: ${context}...`);
    run(`kubectl config use-context ${context}`);

    // 2. Listar namespaces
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
        return;
    }

    // 3. Listar pods
    console.log(`\nBuscando pods no namespace ${namespace}...`);
    const pods = run(`kubectl get pods -n ${namespace} -o custom-columns=NAME:.metadata.name --no-headers`).split('\n').filter(Boolean);

    if (pods.length === 0) {
        console.log('Nenhum pod encontrado neste namespace.');
        return;
    }

    const { pod } = await prompts({
        type: 'autocomplete',
        name: 'pod',
        message: 'Selecione o Pod:',
        choices: pods.map(p => ({ title: p, value: p }))
    });

    if (!pod) {
        console.log('Operação cancelada.');
        return;
    }

    // 4. Baixar logs
    const logFileName = `${pod}.log`;
    console.log(`\nBaixando logs do pod ${pod} para o arquivo ${logFileName}...`);
    
    try {
        execSync(`kubectl logs ${pod} -n ${namespace} > ${logFileName}`);
        console.log(`✅ Logs baixados com sucesso no arquivo: ${logFileName}`);
    } catch (e) {
        console.error(`Erro ao baixar logs do pod ${pod}. Pode ser que ele tenha múltiplos containers.`);
        console.log('Tentando com --all-containers...');
        try {
            execSync(`kubectl logs ${pod} -n ${namespace} --all-containers > ${logFileName}`);
            console.log(`✅ Logs de todos os containers baixados com sucesso no arquivo: ${logFileName}`);
        } catch (e2) {
             console.error(`Falha ao baixar logs. Verifique o pod com o comando: kubectl logs ${pod} -n ${namespace}`);
        }
    }
}

main().catch(console.error);
