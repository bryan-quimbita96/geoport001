// ============================================
// CONFIGURACIÓN DE SUPABASE
// ============================================
const SUPABASE_URL = 'https://ptxlzykwothhhwotjhkc.supabase.co';
// IMPORTANTE: Usa la clave 'anon' (pública), NO la 'service_role'
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB0eGx6eWt3b3RoaGh3b3RqaGtjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjYwMTkxNzYsImV4cCI6MjA4MTU5NTE3Nn0.p4mAS_7eZMmNwwuzQ4qJgmxRP8ne-VQCa3OviK55AtM';

// Inicializar Supabase cuando esté disponible
let supabaseClient = null;

// Esperar a que la librería de Supabase cargue
function initSupabase() {
  if (window.supabase) {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    console.log('✅ Supabase inicializado correctamente');
  } else {
    console.error('❌ Error: Librería de Supabase no cargó. Recarga la página.');
  }
}

// ============================================
// CONFIGURACIÓN DE CAPAS
// ============================================
const CAPAS = [
  { 
    id: 'deslizamientos', 
    nombre: 'Deslizamientos', 
    tabla: 'deslizamientos', 
    geom: 'geom', 
    campoRampa: 'Shape_Area',
    colores: ['#fee5d9','#fcae91','#fb6a4a','#de2d26','#a50f15'],
    icon: '⚠️' 
  },
  { 
    id: 'eventos', 
    nombre: 'Reportes de Eventos', 
    tabla: 'reporte_eventos', 
    geom: 'geom', 
    campoRampa: 'PERSONAS A',
    colores: ['#ffffcc','#ffeb3b','#ff9800','#f44336','#212121'], 
    icon: '📍' 
  },
  { 
    id: 'rios', 
    nombre: 'Ríos', 
    tabla: 'rios', 
    geom: 'geom', 
    campoRampa: 'shape_leng',
    colores: ['#e0f3f8','#abd9e9','#74add1','#4575b4','#313695'], 
    icon: '💧' 
  },
  { 
    id: 'suelo', 
    nombre: 'Uso de Suelo', 
    tabla: 'uso_suelo_pallatanga', 
    geom: 'geom', 
    campoRampa: 'uso',
    mapeo: { 'Bosque': '#228B22', 'Agrícola': '#DAA520', 'Urbano': '#808080' },
    icon: '🌱' 
  },
  { 
    id: 'vias', 
    nombre: 'Vías', 
    tabla: 'vias', 
    geom: 'geom', 
    campoRampa: 'length',
    colores: ['#f7f7f7','#cccccc','#969696','#252525'], 
    icon: '🛣️' 
  }
];

let map, layers = {}, visible = {}, stats = {};

// ============================================
// FUNCIÓN PARA CALCULAR COLOR
// ============================================
function calcularColor(valor, rampa, min, max) {
  if (valor == null) return '#ccc';
  const normalizado = (max === min) ? 0 : (valor - min) / (max - min);
  const indice = Math.min(Math.floor(normalizado * rampa.length), rampa.length - 1);
  return rampa[indice];
}

// ============================================
// INICIALIZACIÓN
// ============================================
async function init() {
  // Inicializar Supabase primero
  initSupabase();
  
  // Crear mapa
  map = L.map('map').setView([-1.988, -78.965], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors'
  }).addTo(map);

  // Cargar capas
  await cargarCapas();
  actualizarUI();
  setupEventListeners();
}

// ============================================
// CARGAR CAPAS DESDE SUPABASE
// ============================================
async function cargarCapas() {
  if (!supabaseClient) {
    console.error('❌ Supabase no está inicializado. Intenta recargar la página.');
    return;
  }

  for (const capa of CAPAS) {
    try {
      console.log(`📦 Cargando ${capa.nombre}...`);
      
      const { data, error } = await supabaseClient.from(capa.tabla).select('*');
      
      if (error) {
        throw new Error(`Error en Supabase: ${error.message}`);
      }

      if (!data || data.length === 0) {
        console.warn(`⚠️ ${capa.nombre}: No hay datos`);
        stats[capa.id] = 0;
        visible[capa.id] = false;
        continue;
      }

      // Calcular rango para la rampa
      const valores = data
        .map(d => parseFloat(d[capa.campoRampa]))
        .filter(v => !isNaN(v) && v !== null);
      
      const min = valores.length > 0 ? Math.min(...valores) : 0;
      const max = valores.length > 0 ? Math.max(...valores) : 0;

      // Crear features
      const features = data.map(item => {
        let geometry = item[capa.geom];
        
        // Parsear geometría si viene como string
        if (typeof geometry === 'string') {
          try {
            geometry = JSON.parse(geometry);
          } catch (e) {
            console.warn(`⚠️ No se pudo parsear geometría:`, e);
            return null;
          }
        }
        
        return { 
          type: 'Feature', 
          properties: item, 
          geometry 
        };
      }).filter(f => f !== null && f.geometry);

      // Crear capa GeoJSON
      layers[capa.id] = L.geoJSON({ type: 'FeatureCollection', features }, {
        style: (feature) => {
          const val = parseFloat(feature.properties[capa.campoRampa]);
          let color;
          
          if (capa.mapeo) {
            // Tipo categórico
            color = capa.mapeo[feature.properties[capa.campoRampa]] || '#95E1D3';
          } else {
            // Tipo gradiente
            color = calcularColor(val, capa.colores, min, max);
          }
          
          return { 
            color: color, 
            weight: 3, 
            opacity: 0.8, 
            fillOpacity: 0.6 
          };
        },
        pointToLayer: (feature, latlng) => {
          const val = parseFloat(feature.properties[capa.campoRampa]);
          let color;
          
          if (capa.mapeo) {
            color = capa.mapeo[feature.properties[capa.campoRampa]] || '#95E1D3';
          } else {
            color = calcularColor(val, capa.colores, min, max);
          }
          
          return L.circleMarker(latlng, { 
            radius: 8, 
            fillColor: color, 
            color: '#fff', 
            weight: 2, 
            fillOpacity: 0.9 
          });
        },
        onEachFeature: (feature, layer) => {
          let popupContent = `<b>${capa.nombre}</b><br>`;
          popupContent += `${capa.campoRampa}: ${feature.properties[capa.campoRampa] || 'N/A'}`;
          layer.bindPopup(popupContent);
          
          // Evento click para mostrar más información
          layer.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            mostrarInfo(capa, feature);
          });
        }
      }); // Capas desactivadas por defecto - NO se agregan al mapa

      stats[capa.id] = features.length;
      visible[capa.id] = false; // Capas inician desactivadas
      console.log(`✅ ${capa.nombre}: ${features.length} registros cargados`);
      
    } catch (err) {
      console.error(`❌ Error en ${capa.nombre}:`, err.message);
      stats[capa.id] = 0;
      visible[capa.id] = false;
    }
  }
}

// Actualizar UI
function actualizarUI() {
  const container = document.getElementById('layers-container');
  container.innerHTML = '';
  
  CAPAS.forEach(capa => {
    const div = document.createElement('div');
    div.className = `layer-item ${visible[capa.id] ? 'visible' : ''}`;
    
    const count = stats[capa.id] || 0;
    
    div.innerHTML = `
      <div class="layer-header">
        <input type="checkbox" class="layer-toggle" ${visible[capa.id] ? 'checked' : ''} onchange="toggleCapa('${capa.id}')">
        <div class="layer-info">
          <strong>${capa.icon} ${capa.nombre}</strong>
          <small>${count} elementos</small>
        </div>
      </div>
      <span class="layer-count">${count}</span>
    `;
    
    container.appendChild(div);
  });

  // Actualizar contador de capas
  document.getElementById('layer-count').textContent = CAPAS.length;
}

// Togglear capa visible/oculta
function toggleCapa(capaId) {
  if (layers[capaId]) {
    if (map.hasLayer(layers[capaId])) {
      map.removeLayer(layers[capaId]);
      visible[capaId] = false;
    } else {
      map.addLayer(layers[capaId]);
      visible[capaId] = true;
    }
  }
}

// ============================================
// GESTIÓN DE EVENTOS Y EVENT LISTENERS
// ============================================
function setupEventListeners() {
  // Tema claro/oscuro
  document.getElementById('btn-theme').addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    console.log('🌓 Tema cambiado');
  });

  // Ayuda
  document.getElementById('btn-help').addEventListener('click', () => {
    document.getElementById('modal-help').style.display = 'flex';
  });

  // Cerrar modales con botón X
  document.querySelectorAll('.modal-close').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const modal = e.target.closest('.modal');
      if (modal) {
        modal.style.display = 'none';
      }
    });
  });

  // Cerrar modales al hacer clic fuera
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.style.display = 'none';
      }
    });
  });

  // Tabs
  document.querySelectorAll('.tab-modern').forEach(tab => {
    tab.addEventListener('click', () => {
      const tabName = tab.dataset.tab;
      
      // Desactivar todos los tabs
      document.querySelectorAll('.tab-modern').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      
      // Activar el seleccionado
      tab.classList.add('active');
      document.getElementById(tabName).classList.add('active');
    });
  });

  // Botones de zoom y navegación del mapa
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    map.zoomIn();
  });

  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    map.zoomOut();
  });

  document.getElementById('btn-center').addEventListener('click', () => {
    map.setView([-1.988, -78.965], 12);
  });

  document.getElementById('btn-export').addEventListener('click', () => {
    const analisisData = {
      titulo: 'GeoAnalytics - Exportación de Datos',
      fecha: new Date().toLocaleString('es-ES'),
      zona: 'Pallatanga, Chimborazo, Ecuador',
      capas: CAPAS.map(capa => ({
        nombre: capa.nombre,
        cantidad: stats[capa.id] || 0
      }))
    };

    const dataStr = JSON.stringify(analisisData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geoanalytics_${new Date().getTime()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    alert('✅ Datos exportados correctamente');
  });

  // Búsqueda de capas
  document.getElementById('search-input').addEventListener('input', (e) => {
    const searchTerm = e.target.value.toLowerCase();
    const items = document.querySelectorAll('.layer-item');
    
    items.forEach(item => {
      const nombre = item.querySelector('.layer-info strong').textContent.toLowerCase();
      if (nombre.includes(searchTerm)) {
        item.style.display = '';
      } else {
        item.style.display = 'none';
      }
    });
  });

  // Cerrar info panel
  document.getElementById('btn-close-info').addEventListener('click', () => {
    document.getElementById('info-panel').style.display = 'none';
  });
}

// ============================================
// MOSTRAR INFORMACIÓN DE ELEMENTO
// ============================================
function mostrarInfo(capa, feature) {
  const infoPanel = document.getElementById('info-panel');
  const infoContent = document.getElementById('info-content');
  
  let html = `<h3>${capa.nombre}</h3>`;
  html += `<div class="info-properties">`;
  
  for (const [key, value] of Object.entries(feature.properties)) {
    if (key !== capa.geom && value !== null) {
      html += `
        <div class="info-property">
          <strong>${key}:</strong>
          <span>${value}</span>
        </div>
      `;
    }
  }
  
  html += `</div>`;
  
  infoContent.innerHTML = html;
  infoPanel.style.display = 'flex';
}

// ============================================
// ANÁLISIS
// ============================================
function generarAnalisis() {
  const modal = document.getElementById('modal-analysis');
  const modalBody = document.getElementById('modal-body');
  
  let html = `
    <div style="padding: 40px;">
      <h2 style="margin-bottom: 20px;">📊 Análisis de Capas Geoespaciales</h2>
      
      <div style="background: linear-gradient(135deg, rgba(102, 126, 234, 0.1), rgba(118, 75, 162, 0.1)); padding: 16px; border-radius: 8px; margin-bottom: 24px;">
        <p style="margin: 0; font-size: 14px;">
          <strong>Fecha de Análisis:</strong> ${new Date().toLocaleString('es-ES')}<br>
          <strong>Zona de Estudio:</strong> Pallatanga, Chimborazo, Ecuador<br>
          <strong>Total de Registros:</strong> ${CAPAS.reduce((sum, c) => sum + (stats[c.id] || 0), 0)}
        </p>
      </div>

      <h3 style="margin-top: 20px; margin-bottom: 12px;">📈 Resumen por Capa</h3>
  `;

  CAPAS.forEach(capa => {
    const count = stats[capa.id] || 0;
    const porcentaje = CAPAS.reduce((sum, c) => sum + (stats[c.id] || 0), 0) > 0 
      ? ((count / CAPAS.reduce((sum, c) => sum + (stats[c.id] || 0), 0)) * 100).toFixed(1)
      : 0;
    
    html += `
      <div style="background: rgba(255, 255, 255, 0.4); padding: 12px; border-radius: 8px; margin-bottom: 12px; border-left: 4px solid #667eea;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong>${capa.icon} ${capa.nombre}</strong>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: var(--text-secondary);">
              ${count} elementos | ${porcentaje}% del total
            </p>
          </div>
        </div>
      </div>
    `;
  });

  html += `
      </div>
  `;

  // Información de la zona
  html += `
      <div style="margin-top: 24px; background: linear-gradient(135deg, rgba(102, 126, 234, 0.1), rgba(118, 75, 162, 0.1)); padding: 16px; border-radius: 8px; border: 1px solid rgba(102, 126, 234, 0.2);">
        <h4 style="margin-bottom: 12px;">📍 Zona de Estudio</h4>
        <p style="margin: 0; font-size: 12px; line-height: 1.8;">
          <strong>Ubicación:</strong> Pallatanga, Chimborazo, Ecuador<br>
          <strong>Coordenadas:</strong> -1.254°, -78.871°<br>
          <strong>Proyección:</strong> WGS84 (EPSG:4326)<br>
          <strong>Capas Cargadas:</strong> ${CAPAS.length} capas geoespaciales
        </p>
      </div>
  `;

  // Botones de acción
  html += `
      <div style="display: flex; gap: 8px; margin-top: 16px;">
        <button onclick="exportarAnalisis()" style="flex: 1; padding: 10px; background: linear-gradient(135deg, #667eea, #764ba2); color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 12px;">
          📥 Exportar Análisis
        </button>
        <button onclick="actualizarAnalisis()" style="flex: 1; padding: 10px; background: rgba(102, 126, 234, 0.1); color: #667eea; border: 1px solid #667eea; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 12px;">
          🔄 Actualizar
        </button>
      </div>
    </div>
  `;

  modalBody.innerHTML = html;
  modal.style.display = 'flex';
}

// Exportar análisis como PDF/JSON
function exportarAnalisis() {
  const analisisData = {
    titulo: 'GeoAnalytics - Reporte de Análisis',
    fecha: new Date().toLocaleString('es-ES'),
    zona: 'Pallatanga, Chimborazo, Ecuador',
    resumen: {
      totalRegistros: CAPAS.reduce((sum, c) => sum + (stats[c.id] || 0), 0),
      totalCapas: CAPAS.length
    },
    capas: CAPAS.map(capa => ({
      nombre: capa.nombre,
      cantidad: stats[capa.id] || 0,
      atributo: capa.campoRampa,
      tipo: capa.mapeo ? 'Categórico' : 'Gradiente'
    }))
  };

  const dataStr = JSON.stringify(analisisData, null, 2);
  const dataBlob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(dataBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `analisis_geoanalytics_${new Date().getTime()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  
  alert('✅ Análisis exportado correctamente');
}

// Actualizar análisis
function actualizarAnalisis() {
  console.log('🔄 Actualizando análisis...');
  generarAnalisis();
  alert('✅ Análisis actualizado');
}

// ============================================
// MÓDULO DE DENUNCIAS
// ============================================

// Variables para el módulo de denuncias
let ubicacionActual = { latitude: null, longitude: null };
let severidadSeleccionada = '';

// Obtener ubicación actual del dispositivo
function obtenerUbicacion() {
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        ubicacionActual.latitude = position.coords.latitude;
        ubicacionActual.longitude = position.coords.longitude;
        
        // Mostrar ubicación en el formulario
        document.getElementById('ubicacion-display').innerHTML = `
          📍 ${ubicacionActual.latitude.toFixed(4)}, ${ubicacionActual.longitude.toFixed(4)}
        `;
        
        // Guardar en inputs ocultos
        document.getElementById('input-latitude').value = ubicacionActual.latitude;
        document.getElementById('input-longitude').value = ubicacionActual.longitude;
        
        console.log('✅ Ubicación obtenida:', ubicacionActual);
      },
      (error) => {
        console.error('❌ Error obteniendo ubicación:', error);
        // Usar coordenadas de Pallatanga como fallback
        ubicacionActual.latitude = -1.254;
        ubicacionActual.longitude = -78.871;
        document.getElementById('ubicacion-display').innerHTML = `
          📍 ${ubicacionActual.latitude.toFixed(4)}, ${ubicacionActual.longitude.toFixed(4)} (ubicación aproximada)
        `;
        console.log('ℹ️ Se usan coordenadas de Pallatanga como ubicación aproximada');
      }
    );
  } else {
    console.error('❌ Geolocalización no soportada');
    document.getElementById('ubicacion-display').innerHTML = `
      ❌ Tu navegador no soporta geolocalización
    `;
  }
}

// Abrir modal de denuncias
document.getElementById('btn-denuncia').addEventListener('click', () => {
  console.log('📋 Abriendo formulario de denuncias');
  obtenerUbicacion();
  document.getElementById('modal-denuncia').style.display = 'flex';
  
  // Resetear formulario
  document.getElementById('form-denuncia').reset();
  document.getElementById('input-severidad').value = '';
  severidadSeleccionada = '';
  document.querySelectorAll('.btn-severity').forEach(btn => {
    btn.style.borderWidth = '2px';
    btn.style.background = 'transparent';
  });
});

// Botones de severidad
document.querySelectorAll('.btn-severity').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    
    // Desseleccionar todos
    document.querySelectorAll('.btn-severity').forEach(b => {
      b.style.borderWidth = '2px';
      b.style.background = 'transparent';
    });
    
    // Seleccionar este
    btn.style.borderWidth = '3px';
    btn.style.background = btn.style.color + '20';
    
    severidadSeleccionada = btn.dataset.severity;
    document.getElementById('input-severidad').value = severidadSeleccionada;
  });
});

// Enviar denuncia
document.getElementById('form-denuncia').addEventListener('submit', async (e) => {
  e.preventDefault();
  
  // Validar campos requeridos
  const tipoEvento = document.getElementById('input-tipo-evento').value;
  const descripcion = document.getElementById('input-descripcion').value;
  
  if (!tipoEvento) {
    alert('⚠️ Por favor selecciona un tipo de evento');
    return;
  }
  
  if (!severidadSeleccionada) {
    alert('⚠️ Por favor selecciona una severidad');
    return;
  }
  
  if (descripcion.length < 1) {
    alert('⚠️ Por favor escribe una descripción');
    return;
  }
  
  if (!ubicacionActual.latitude || !ubicacionActual.longitude) {
    alert('⚠️ No se pudo obtener tu ubicación. Por favor intenta de nuevo.');
    return;
  }
  
  // Mostrar estado de carga
  const statusDiv = document.getElementById('denuncia-status');
  statusDiv.style.display = 'block';
  statusDiv.style.background = 'rgba(102, 126, 234, 0.1)';
  statusDiv.style.color = '#667eea';
  statusDiv.innerHTML = '⏳ Enviando denuncia...';
  
  try {
    // Crear objeto de denuncia (SIN geom para evitar errores PostGIS)
    const denuncia = {
      latitude: ubicacionActual.latitude,
      longitude: ubicacionActual.longitude,
      tipo_evento: tipoEvento,
      descripcion: descripcion.trim(),
      severidad: severidadSeleccionada,
      nombre_denunciante: document.getElementById('input-nombre').value || null,
      correo_denunciante: document.getElementById('input-correo').value || null,
      telefono_denunciante: document.getElementById('input-telefono').value || null,
      estado: 'Pendiente'
    };
    
    console.log('📤 Enviando denuncia:', denuncia);
    
    // Insertar en Supabase
    const { data, error } = await supabaseClient.from('denuncias').insert([denuncia]).select();
    
    if (error) {
      throw new Error(`Error en Supabase: ${error.message}`);
    }
    
    console.log('✅ Denuncia registrada:', data);
    
    // Mostrar éxito
    statusDiv.style.background = 'rgba(76, 175, 80, 0.1)';
    statusDiv.style.color = '#4CAF50';
    statusDiv.innerHTML = `
      ✅ ¡Denuncia enviada exitosamente!<br>
      <small>ID: ${data[0].id} | Gracias por tu reporte</small>
    `;
    
    // Cerrar modal inmediatamente
    setTimeout(() => {
      document.getElementById('modal-denuncia').style.display = 'none';
      // Resetear formulario
      document.getElementById('form-denuncia').reset();
      document.getElementById('input-severidad').value = '';
      severidadSeleccionada = '';
    }, 800);
    
  } catch (error) {
    console.error('❌ Error al enviar denuncia:', error);
    
    statusDiv.style.background = 'rgba(244, 67, 54, 0.1)';
    statusDiv.style.color = '#F44336';
    statusDiv.innerHTML = `
      ❌ Error al enviar denuncia<br>
      <small>${error.message}</small>
    `;
  }
});

// ============================================
// ESPERAR A QUE EL DOM ESTÉ LISTO
// ============================================
document.addEventListener('DOMContentLoaded', init);
