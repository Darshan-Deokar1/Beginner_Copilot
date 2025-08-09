const vscode = require('vscode');

// Global variable to hold the captured text from the active editor
let capturedEditorText = "";

function escapeForHTML(text) {
    if (typeof text !== 'string') {
        console.warn('escapeForHTML received non-string input:', text);
        text = String(text); // Attempt to convert
    }
    return text.replace(/&/g, "&amp;")
             .replace(/</g, "&lt;")
             .replace(/>/g, "&gt;");
}

function openFormPanel(capturedText) {
    const panel = vscode.window.createWebviewPanel(
        'copilotForm', // Internal ID
        'Copilot Query Form', // Title shown to user
        vscode.ViewColumn.Active,
        {
            enableScripts: true
        }
    );

    panel.webview.html = getFormHtml();

    panel.webview.onDidReceiveMessage(async message => {
        if (message.command === 'runQuery') {
            // Use the captured text passed in from activation
            const finalQuery = capturedText + "\n" + message.query;
            panel.webview.postMessage({ command: 'status', text: 'Sending query to master agent...' });
            await callMasterAgent(finalQuery);
            panel.webview.postMessage({ command: 'status', text: 'Query processed. Check output panels.' });
        }
    });
}

function getFormHtml() {
    return `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Copilot Query Form</title>
            <style>
                body { font-family: sans-serif; padding: 20px; }
                textarea { width: 100%; margin-bottom: 10px; font-size: 1em; }
                button { font-size: 1em; padding: 8px 16px; }
                #status { margin-top: 10px; }
            </style>
        </head>
        <body>
            <h2>Enter Your Query</h2>
            <p>This query will be combined with the text selected (or entire document) from your editor.</p>
            <textarea id="userQuery" rows="4" placeholder="Enter additional query text here..."></textarea>
            <button id="runBtn">Run Query</button>
            <div id="status"></div>
            <script>
                const vscode = acquireVsCodeApi();
                document.getElementById('runBtn').addEventListener('click', () => {
                    const query = document.getElementById('userQuery').value;
                    vscode.postMessage({ command: 'runQuery', query: query });
                });
                window.addEventListener('message', event => {
                    const message = event.data;
                    if(message.command === 'status'){
                        document.getElementById('status').textContent = message.text;
                    }
                });
            </script>
        </body>
        </html>
    `;
}

function callMasterAgent(query) {
    const masterUrl = "http://127.0.0.1:5328/callMaster";
    return fetch(masterUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: query })
    })
    .then((res) => res.json())
    .then((masterResp) => {
        const plan = masterResp.plan;
        if (!plan || !Array.isArray(plan)) {
            vscode.window.showErrorMessage("Invalid execution plan from master agent.");
            return;
        }
        // Iterate over each step in the plan
        plan.forEach((item) => {
            const agent = item.agent.toLowerCase();
            const agentPrompt = item.prompt;
            let endpoint = "";
            let viewColumn = vscode.ViewColumn.Active;
            switch (agent) {
                case "concept":
                    endpoint = "http://127.0.0.1:5328/agent/concept";
                    viewColumn = vscode.ViewColumn.Two;
                    break;
                case "code":
                    endpoint = "http://127.0.0.1:5328/agent/code";
                    viewColumn = vscode.ViewColumn.Three;
                    break;
                case "debug":
                    endpoint = "http://127.0.0.1:5328/agent/debug";
                    viewColumn = vscode.ViewColumn.Two;
                    break;
                case "progress":
                    endpoint = "http://127.0.0.1:5328/agent/progress";
                    viewColumn = vscode.ViewColumn.One;
                    break;
                default:
                    return;
            }
            fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prompt: agentPrompt })
            })
            .then((res) => res.json())
            .then((agentResp) => {
                // Log code agent response for debugging purposes
                if (agent === "code") {
                    console.log("Code agent response:", agentResp);
                }
                openAgentPanel(agent, agentResp, viewColumn);
            })
            .catch((err) => {
                vscode.window.showErrorMessage(`Error calling ${agent} endpoint: ${err}`);
            });
        });
    })
    .catch((err) => {
        vscode.window.showErrorMessage("Master agent call failed: " + err);
    });
}

function formatLinks(response) {
    const links = [];
    if (response.links && response.links.organic && Array.isArray(response.links.organic) && response.links.organic.length > 0) {
        response.links.organic.forEach(linkObj => {
            if (linkObj.link) {
                links.push({
                    title: linkObj.title || linkObj.link,
                    url: linkObj.link
                });
            }
        });
    }
    return links;
}

function openAgentPanel(agent, response, viewColumn) {
    const panelId = `${agent}Panel_${Date.now()}`;
    const panelTitle = `${capitalize(agent)} Output`;
    const panel = vscode.window.createWebviewPanel(
        panelId,
        panelTitle,
        viewColumn,
        { enableScripts: true, retainContextWhenHidden: true }
    );

    if (agent === "progress") {
        const currentConcepts = Array.isArray(response["Current Concepts"]) ? response["Current Concepts"] : [];
        const recommendations = Array.isArray(response["Recommendations"]) ? response["Recommendations"] : [];
        const currentConceptsEscaped = escapeForHTML(JSON.stringify(currentConcepts, null, 2));
        const recommendationsEscaped = escapeForHTML(JSON.stringify(recommendations, null, 2));

        panel.webview.html = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Progress Agent Output</title>
            <style>
            body {
                font-family: sans-serif;
                margin: 0;
                padding: 20px;
                background-color: #f8f8f8;
            }
            h2 {
                margin-top: 0;
            }
            pre {
                background-color: #ffffff;
                padding: 10px;
                border: 1px solid #ddd;
                border-radius: 4px;
                overflow-x: auto;
            }
            .section {
                margin-bottom: 20px;
            }
            </style>
        </head>
        <body>
            <h2>Progress Agent Output</h2>
            <div class="section">
            <h3>Current Concepts</h3>
            <pre>${currentConceptsEscaped}</pre>
            </div>
            <div class="section">
            <h3>Recommendations</h3>
            <pre>${recommendationsEscaped}</pre>
            </div>
        </body>
        </html>`;
        return;
    }

    // Build primary content
    let primaryLabel, rawPrimary;
    if (agent === "code") {
        primaryLabel = "Code";
        const key = Object.keys(response).find(k => k.toLowerCase() === 'code');
        rawPrimary = key ? String(response[key]) : "No code provided.";
    } else {
        primaryLabel = "Explanation";
        const key = Object.keys(response).find(k => k.toLowerCase() === 'explanation');
        rawPrimary = key ? String(response[key]) : "No explanation provided.";
    }
    const primaryHTML = `<pre>${escapeForHTML(rawPrimary)}</pre>`;

    // Build links list - using href="#" and data-url attributes for our custom handling
    const links = formatLinks(response);
    const linksList = links.map((l, index) =>
        `<li><a href="#" data-url="${l.url}">${index + 1}. ${escapeForHTML(l.title)}</a></li>`
    ).join('');
    
    // Updated links HTML to use direct content loading instead of iframe
    const linksHTML = `
      <div>
        <ul id="linkList">
          ${linksList || '<li>(no links)</li>'}
        </ul>
        <div id="loadingIndicator" style="display: none; margin: 20px 0;">Loading page content...</div>
        <div id="pageContent" style="width:100%; height:500px; border:1px solid #ccc; overflow: auto; padding: 15px; margin-top: 15px;"></div>
        <div id="errorMessage" style="color: red; display: none; margin-top: 10px;"></div>
      </div>
    `;

    panel.webview.html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${panelTitle}</title>
    <style>
      body { font-family: sans-serif; margin:0; padding:0; }
      .tabs { display:flex; border-bottom:1px solid #ccc; }
      .tab { padding:10px 15px; cursor:pointer; }
      .tab.active { font-weight:bold; border-bottom:2px solid #000; }
      .content { padding:15px; }
      #linkList li { margin-bottom:5px; }
      #linkList a { text-decoration:none; color:#0066cc; }
    </style>
    </head>
    <body>
      <div class="tabs">
        <div class="tab active" data-view="primary">${primaryLabel}</div>
        ${links.length ? `<div class="tab" data-view="links">Links</div>` : ''}
      </div>
      <div class="content" id="content">
        ${primaryHTML}
      </div>
      <script>












      
        (function() {
          const vscode = acquireVsCodeApi();
          const tabs    = document.querySelectorAll('.tab');
          const content = document.getElementById('content');
          const pHTML   = ${JSON.stringify(primaryHTML)};
          const lHTML   = ${JSON.stringify(linksHTML)};

          function bindLinkClicks() {
            const linkList = document.getElementById('linkList');
            const loadingIndicator = document.getElementById('loadingIndicator');
            const pageContent = document.getElementById('pageContent');
            const errorMessage = document.getElementById('errorMessage');

            if (!linkList) return;
            linkList.addEventListener('click', e => {
              if (e.target.tagName === 'A') {
                e.preventDefault();
                const url = e.target.getAttribute('data-url');
                
                // Show loading state
                loadingIndicator.style.display = 'block';
                pageContent.innerHTML = '';
                errorMessage.style.display = 'none';
                
                // Send message to extension to load the page
                vscode.postMessage({ command: 'loadPage', url: url });
              }
            });
          }

          // Handle messages from the extension
          window.addEventListener('message', event => {
            const message = event.data;
            
            if (message.command === 'pageLoaded') {
              const loadingIndicator = document.getElementById('loadingIndicator');
              const pageContent = document.getElementById('pageContent');
              const errorMessage = document.getElementById('errorMessage');
              
              if (loadingIndicator) loadingIndicator.style.display = 'none';
              
              if (message.success) {
                if (pageContent) pageContent.innerHTML = message.html;
              } else {
                if (errorMessage) {
                  errorMessage.textContent = 'Failed to load page: ' + message.error;
                  errorMessage.style.display = 'block';
                }
              }
            }
          });

          tabs.forEach(tab => {
            tab.addEventListener('click', () => {
              tabs.forEach(t => t.classList.remove('active'));
              tab.classList.add('active');
              if (tab.dataset.view === 'primary') {
                content.innerHTML = pHTML;
              } else {
                content.innerHTML = lHTML;
                bindLinkClicks();
              }
            });
          });
        })();
      </script>
    </body>
    </html>`;
    
    // Set up message handler for loading pages
    panel.webview.onDidReceiveMessage(async message => {
      if (message.command === 'loadPage') {
        try {
          // Fetch the page content
          const response = await fetch(message.url);
          const html = await response.text();
          
          // Send the content back to the webview
          panel.webview.postMessage({ 
            command: 'pageLoaded',
            success: true,
            html: html
          });
        } catch (error) {
          // Handle errors
          panel.webview.postMessage({ 
            command: 'pageLoaded',
            success: false,
            error: error.message || 'Unknown error occurred'
          });
        }
      }
    });
}

function capitalize(str) {
    if (typeof str !== 'string' || str.length === 0) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function activate(context) {
    let disposable = vscode.commands.registerCommand('extension.showCopilotForm', () => {
        // Capture the selected text from the active editor
        let capturedText = "";
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            capturedText = editor.document.getText(editor.selection);
            if (!capturedText.trim()) {
                capturedText = editor.document.getText();
            }
        }
        capturedEditorText = capturedText;
        openFormPanel(capturedEditorText);
    });
    context.subscriptions.push(disposable);
}

function deactivate() {
    console.log('Extension "your-extension-name" is now deactivated.');
}

module.exports = {
    activate,
    deactivate
};
