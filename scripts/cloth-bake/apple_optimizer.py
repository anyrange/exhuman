"""Run the learned update on Metal with the tailored solver's native contacts."""
import os
from pathlib import Path
import sys

import numpy as np
from nedo_sim.core.network import History, MIN_LOG_SCALE


class AppleOptimizer:
    """Adapter for the optimizer call on one solver, never a global patch.

    The next input must use the motion *after* CPU collision projection.
    Passing MLX's unprojected update back as history breaks cuff contacts.
    """
    def __init__(self, sim):
        # Append the existing, pinned NeDO-Metal installation. Keep SciPy,
        # NumPy and the native bridge from the ordinary tailored environment.
        metal = Path(os.environ['NEDO_PATH']).parent / 'metal'
        abi = f'python{sys.version_info.major}.{sys.version_info.minor}'
        sys.path.extend([str(metal / 'src'), str(metal / '.venv' / 'lib' / abi / 'site-packages')])
        import mlx.core as mx
        from nedo_metal.network import graph_neighbors, load_optimizer

        if not mx.metal.is_available():
            raise RuntimeError('Metal is unavailable for the NeDO optimizer')
        mx.set_default_device(mx.gpu)
        self.mx = mx
        self.native = sim._native
        self.name = f"NeDO MLX Metal ({mx.device_info()['device_name']}) + CPU contacts"
        self.calls = 0
        graph = graph_neighbors(sim.model.edges, len(sim.model.rest))
        pins = mx.array(sim.model.pinned)
        network = load_optimizer()
        mx.eval(graph, pins, network.parameters())

        @mx.compile
        def predict(g, history):
            update, (raw, _, scale) = network(g, history, pins, graph)
            # Preserve the native optimizer's minimum displacement scale.
            bounded = mx.maximum(scale, MIN_LOG_SCALE)
            return update * mx.exp(bounded - scale), raw, bounded
        self.predict = predict

    def __getattr__(self, key):
        return getattr(self.native, key)

    def network_forward(self, network, grad, history, pinned, graph, pinned_u8=None):
        mx = self.mx
        prior = (history.last_gradient, history.last_update, history.log_scale)
        update, raw, scale = self.predict(mx.array(grad), tuple(map(mx.array, prior)))
        mx.eval(update, raw, scale)
        self.calls += 1
        delta = np.asarray(update)
        return delta, History(np.asarray(raw), delta, np.asarray(scale))
