const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');

const app = express();
const PORT = 3000; 

// --- Configuración de la Base de Datos SQLite ---
const DB_PATH = '../db/dashboard.db'; 
let db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('Error al conectar a la base de datos:', err.message);
    } else {
        console.log(`Conectado a la base de datos SQLite en ${DB_PATH}`);
        // Crear tablas si no existen
        db.serialize(() => {
            // Tabla de Tareas (Tasks)
            db.run(`
                CREATE TABLE IF NOT EXISTS tasks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    description TEXT,
                    completed BOOLEAN DEFAULT 0,
                    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `, (err) => {
                if (err) console.error("Error al crear la tabla 'tasks':", err.message);
                else console.log("Tabla 'tasks' verificada/creada.");
            });

            // Tabla de Mensajes de Chat (Messages)
            // Se añade 'model' (para el bot) y 'sender' (user/bot)
            // 'linkedTaskId' será una FK opcional a la tabla 'tasks'
            db.run(`
                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    chatId TEXT NOT NULL, -- Para agrupar mensajes de un mismo chat/conversación
                    sender TEXT NOT NULL CHECK(sender IN ('user', 'bot')),
                    message TEXT NOT NULL,
                    model TEXT, -- Nombre o ID del modelo de bot usado (ej: 'GPT-4', 'Bard')
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                    linkedTaskId INTEGER, -- ID de la tarea asociada a este mensaje (opcional)
                    FOREIGN KEY (linkedTaskId) REFERENCES tasks(id) ON DELETE SET NULL
                )
            `, (err) => {
                if (err) console.error("Error al crear la tabla 'messages':", err.message);
                else console.log("Tabla 'messages' verificada/creada.");
            });
        });
    }
});

// --- Middleware ---
app.use(cors()); // Habilita CORS para todas las rutas (permite peticiones desde Angular)
app.use(express.json()); // Permite a Express parsear cuerpos de solicitud JSON

// --- Rutas de la API (CRUDs) ---

// --- CRUD para Tasks ---

// GET todas las tareas
app.get('/api/tasks', (req, res) => {
    db.all("SELECT * FROM tasks ORDER BY createdAt DESC", [], (err, rows) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        res.json({ message: "success", data: rows });
    });
});

// GET una tarea por ID
app.get('/api/tasks/:id', (req, res) => {
    const { id } = req.params;
    db.get("SELECT * FROM tasks WHERE id = ?", [id], (err, row) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        if (!row) {
            res.status(404).json({ message: "Task not found" });
            return;
        }
        res.json({ message: "success", data: row });
    });
});

// POST crear una nueva tarea
app.post('/api/tasks', (req, res) => {
    const { title, description } = req.body;
    if (!title) {
        res.status(400).json({ error: "Title is required" });
        return;
    }
    db.run(
        `INSERT INTO tasks (title, description) VALUES (?, ?)`,
        [title, description || null], // description puede ser null
        function(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.status(201).json({
                message: "success",
                data: {
                    id: this.lastID,
                    title,
                    description: description || null,
                    completed: 0,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                }
            });
        }
    );
});

// PUT/PATCH actualizar una tarea
app.put('/api/tasks/:id', (req, res) => {
    const { id } = req.params;
    const { title, description, completed } = req.body;
    const updatedAt = new Date().toISOString();

    db.run(
        `UPDATE tasks SET
            title = COALESCE(?, title),
            description = COALESCE(?, description),
            completed = COALESCE(?, completed),
            updatedAt = ?
        WHERE id = ?`,
        [title, description, completed, updatedAt, id],
        function(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            if (this.changes === 0) {
                res.status(404).json({ message: "Task not found or no changes" });
                return;
            }
            // Para devolver la tarea actualizada, se podría hacer otra consulta GET
            res.json({ message: "success", changes: this.changes });
        }
    );
});

// DELETE una tarea
app.delete('/api/tasks/:id', (req, res) => {
    const { id } = req.params;
    db.run("DELETE FROM tasks WHERE id = ?", id, function(err) {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        if (this.changes === 0) {
            res.status(404).json({ message: "Task not found" });
            return;
        }
        res.json({ message: "success", changes: this.changes });
    });
});

// --- CRUD para Messages ---

// GET todos los mensajes (con paginación o filtrado si es necesario)
// Opcional: Filtrar por chatId para obtener una conversación específica
app.get('/api/messages', (req, res) => {
    const { chatId } = req.query; // Puedes pasar un chatId como query param: /api/messages?chatId=abc
    let sql = "SELECT m.*, t.title AS linkedTaskTitle FROM messages m LEFT JOIN tasks t ON m.linkedTaskId = t.id ORDER BY timestamp ASC";
    let params = [];

    if (chatId) {
        sql = "SELECT m.*, t.title AS linkedTaskTitle FROM messages m LEFT JOIN tasks t ON m.linkedTaskId = t.id WHERE m.chatId = ? ORDER BY timestamp ASC";
        params.push(chatId);
    }

    db.all(sql, params, (err, rows) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        res.json({ message: "success", data: rows });
    });
});

// GET un mensaje por ID
app.get('/api/messages/:id', (req, res) => {
    const { id } = req.params;
    db.get("SELECT m.*, t.title AS linkedTaskTitle FROM messages m LEFT JOIN tasks t ON m.linkedTaskId = t.id WHERE m.id = ?", [id], (err, row) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        if (!row) {
            res.status(404).json({ message: "Message not found" });
            return;
        }
        res.json({ message: "success", data: row });
    });
});

// POST crear un nuevo mensaje
app.post('/api/messages', (req, res) => {
    const { chatId, sender, message, model, linkedTaskId } = req.body;
    if (!chatId || !sender || !message) {
        res.status(400).json({ error: "chatId, sender, and message are required" });
        return;
    }
    if (!['user', 'bot'].includes(sender)) {
        res.status(400).json({ error: "Sender must be 'user' or 'bot'" });
        return;
    }

    db.run(
        `INSERT INTO messages (chatId, sender, message, model, linkedTaskId) VALUES (?, ?, ?, ?, ?)`,
        [chatId, sender, message, model || null, linkedTaskId || null],
        function(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.status(201).json({
                message: "success",
                data: {
                    id: this.lastID,
                    chatId,
                    sender,
                    message,
                    model: model || null,
                    timestamp: new Date().toISOString(),
                    linkedTaskId: linkedTaskId || null
                }
            });
        }
    );
});

// PUT/PATCH actualizar un mensaje (ej: para linkear una tarea)
app.put('/api/messages/:id', (req, res) => {
    const { id } = req.params;
    const { chatId, sender, message, model, linkedTaskId } = req.body;
    const timestamp = new Date().toISOString(); // Actualiza el timestamp si se modifica

    db.run(
        `UPDATE messages SET
            chatId = COALESCE(?, chatId),
            sender = COALESCE(?, sender),
            message = COALESCE(?, message),
            model = COALESCE(?, model),
            linkedTaskId = COALESCE(?, linkedTaskId),
            timestamp = ?
        WHERE id = ?`,
        [chatId, sender, message, model, linkedTaskId, timestamp, id],
        function(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            if (this.changes === 0) {
                res.status(404).json({ message: "Message not found or no changes" });
                return;
            }
            res.json({ message: "success", changes: this.changes });
        }
    );
});

// DELETE un mensaje
app.delete('/api/messages/:id', (req, res) => {
    const { id } = req.params;
    db.run("DELETE FROM messages WHERE id = ?", id, function(err) {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        if (this.changes === 0) {
            res.status(404).json({ message: "Message not found" });
            return;
        }
        res.json({ message: "success", changes: this.changes });
    });
});

// --- Iniciar el Servidor ---
app.listen(PORT, () => {
    console.log(`Servidor Express escuchando en http://localhost:${PORT}`);
});

// Cierra la base de datos cuando la aplicación Express se detiene (Ctrl+C)
process.on('SIGINT', () => {
    db.close((err) => {
        if (err) {
            console.error(err.message);
        }
        console.log('Cerrada la conexión a la base de datos SQLite.');
        process.exit(0);
    });
});