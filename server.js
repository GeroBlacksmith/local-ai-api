const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

app.post('/api/ask-ollama', async (req, res) => {
    try {
        const { prompt,model } = req.body;
        const response = await axios.post('http://localhost:11434/api/generate', {
            model,
            prompt: prompt,
            stream: false
        });
        res.json({ response: response.data.response });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Servidor Express corriendo en http://localhost:${PORT}`);
});